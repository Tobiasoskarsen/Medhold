import { Plus } from "lucide-react";
import { NavLenke as Link } from "@/components/NavLenke";
import { brukGruppering, saksGrupper, saksMerker } from "@/lib/oversikt";
import { createClient } from "@/lib/supabase/server";
import { Skjermramme, Primærknapp, Sekvens, SekvensDel } from "@/components/ui";
import { TomKonvolutt } from "@/components/illustrasjoner/TomKonvolutt";
import { AktivSaksliste } from "./AktivSaksliste";
import { AvsluttedeListe } from "./AvsluttedeListe";
import { GruppertSaksliste, type Gruppe, type GruppeRad } from "./GruppertSaksliste";
import type { Stadium } from "@/lib/gjeld";
import { dagerTil, idagOslo } from "@/lib/dato";
import { rangerSaker } from "@/lib/prioritet";
import { erHastende, fristChipTekst } from "@/lib/frist";
import type { SakStatus, SakUtfall } from "@/lib/types";
import { ProfilKnapp } from "@/components/ProfilKnapp";
import { initialerFra } from "@/lib/tint";
import type { HovedstolAvvik } from "@/lib/hovedstol-konsistens";

type SakRad = {
  id: string;
  kreditor: string | null;
  tittel: string;
  opprinnelig_kreditor: string | null;
  saksnummer: string | null;
  belop_totalt: number | null;
  stadium: Stadium | null;
  status: SakStatus;
  utfall: SakUtfall | null;
  sist_endret: string;
  hovedstol_avvik: HovedstolAvvik[] | null;
};

export default async function KravListePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const initialer = initialerFra(
    (user?.user_metadata?.brevnavn as string | undefined) ??
      (user?.user_metadata?.fornavn as string | undefined),
    user?.email,
  );

  const [{ data: sakData }, { data: fristData }, { data: brevData }] =
    await Promise.all([
      supabase
        .from("saker")
        .select(
          "id, kreditor, tittel, opprinnelig_kreditor, saksnummer, belop_totalt, stadium, status, utfall, sist_endret, hovedstol_avvik",
        )
        .order("sist_endret", { ascending: false }),
      supabase
        .from("frister")
        .select("sak_id, brev_id, forfallsdato")
        .eq("fullfort", false),
      // Nyeste brev per sak (kun for funn-markøren) — ÉN spørring, ingen N+1.
      supabase
        .from("brev")
        .select("id, sak_id, brevdato, opprettet, alvorlig, gebyrsjekk")
        .order("opprettet", { ascending: false }),
    ]);

  const saker = (sakData ?? []) as SakRad[];
  const frister = (fristData ?? []) as {
    sak_id: string;
    brev_id: string | null;
    forfallsdato: string;
  }[];
  const brevRader = (brevData ?? []) as {
    id: string;
    sak_id: string;
    brevdato: string | null;
    opprettet: string;
    alvorlig: boolean;
    gebyrsjekk: unknown;
  }[];

  // Samme rangering som Hjem (lib/prioritet.ts). En gammel utløpt frist vises
  // ikke som «Frist utløpt», og drar ikke saken til toppen.
  const rangering = rangerSaker(saker, frister, brevRader, idagOslo());
  const rangPlass = new Map(rangering.map((r, i) => [r.sak.id, i]));
  const nesteFrist = new Map<string, string>();
  for (const r of rangering) {
    if (r.frist && r.klasse !== "historikk") nesteFrist.set(r.sak.id, r.frist.forfallsdato);
  }

  // Flaggene på radene: samme regel som på Hjem.
  const merker = saksMerker(saker, frister, brevRader, idagOslo());
  const merke = (id: string) => merker.get(id) ?? { frist: null, muligFeil: false };

  // Nærmeste åpne frist først; saker uten frist etter, sortert på sist_endret
  // (stabil sort — sakene er allerede i sist_endret-rekkefølge fra spørringen).
  const etterFrist = (a: SakRad, b: SakRad) => {
    const fa = nesteFrist.get(a.id);
    const fb = nesteFrist.get(b.id);
    if (fa && fb) return fa < fb ? -1 : 1;
    if (fa) return -1;
    if (fb) return 1;
    return 0;
  };
  const { trengerHandling, venter, avsluttet: avsluttede } = saksGrupper(saker);
  const aktiveSortert = [...trengerHandling].sort(
    (a, b) => (rangPlass.get(a.id) ?? 0) - (rangPlass.get(b.id) ?? 0),
  );
  const venterSortert = [...venter].sort(etterFrist);

  function kortData(sak: SakRad) {
    return {
      id: sak.id,
      navn: sak.kreditor ?? sak.tittel,
      saksnummer: sak.saksnummer,
      delNavn: !sak.opprinnelig_kreditor,
      belop: sak.belop_totalt,
      stadium: sak.stadium,
      status: sak.status,
      utfall: sak.utfall,
      ...merke(sak.id),
    };
  }

  // Gruppert visning (kun brukt over terskelen, se lenger ned): raden inni en
  // åpnet gruppe. Saksnummeret skiller sakene fra hverandre.
  function gruppeRad(sak: SakRad): GruppeRad {
    return {
      id: sak.id,
      navn: sak.kreditor ?? sak.tittel,
      saksnummer: sak.saksnummer,
      stadium: sak.stadium,
      belop: sak.belop_totalt,
      ...merke(sak.id),
    };
  }

  // Gruppering på kreditor (§ mockup «gruppert saksliste») — kun over
  // GRUPPERING_TERSKEL saker som trenger handling. Rekkefølgen inni hver gruppe arves fra
  // aktiveSortert (nærmeste frist først); selve gruppene sorteres på samlet
  // beløp (høyest øverst).
  const gruppert = brukGruppering(trengerHandling.length);
  const grupper: Gruppe[] = [];
  const enkeltstaendeSaker: SakRad[] = [];
  if (gruppert) {
    const perKreditor = new Map<string, SakRad[]>();
    for (const sak of aktiveSortert) {
      const navn = sak.kreditor ?? sak.tittel;
      const liste = perKreditor.get(navn);
      if (liste) liste.push(sak);
      else perKreditor.set(navn, [sak]);
    }
    for (const [navn, liste] of perKreditor) {
      if (liste.length === 1) {
        enkeltstaendeSaker.push(liste[0]);
        continue;
      }
      const rader = liste.map(gruppeRad);
      const samletBelop = liste.reduce(
        (sum, s) => sum + (s.belop_totalt ?? 0),
        0,
      );
      let minDager: number | null = null;
      for (const s of liste) {
        const f = nesteFrist.get(s.id);
        if (!f) continue;
        const d = dagerTil(f);
        if (minDager == null || d < minDager) minDager = d;
      }
      grupper.push({
        navn,
        saker: rader,
        samletBelop: samletBelop > 0 ? samletBelop : null,
        muligFeil: rader.some((r) => r.muligFeil),
        fristTekst:
          minDager != null && erHastende(minDager)
            ? fristChipTekst(minDager)
            : null,
      });
    }
    grupper.sort((a, b) => (b.samletBelop ?? 0) - (a.samletBelop ?? 0));
  }
  const antallKreditorer = grupper.length + enkeltstaendeSaker.length;

  return (
    <Skjermramme className="pt-6" animerInn={false}>
      <Sekvens>
      <SekvensDel>
      <div className="flex items-center justify-between gap-3">
        <h1 className="tittel text-blekk">Saker</h1>
        <ProfilKnapp initialer={initialer} className="-mr-1" />
      </div>
      </SekvensDel>

      {saker.length === 0 && (
        <SekvensDel>
          <div className="mt-seksjon flex flex-col items-center px-4 text-center">
            <TomKonvolutt className="size-20 text-blekk" />
            <p className="seksjonstittel mt-4 text-blekk">Ingen saker ennå</p>
            <p className="mt-1.5 text-brod leading-relaxed text-dempet">
              Legg inn ditt første brev, så holder Medhold oversikten.
            </p>
            <div className="mt-5 w-full">
              <Primærknapp href="/legg-til-brev">Legg til brev</Primærknapp>
            </div>
          </div>
        </SekvensDel>
      )}
      {trengerHandling.length > 0 && (
        <SekvensDel>
          <div className="mt-6">
            <h2 className="seksjonstittel mb-gruppe text-blekk">Trenger oppfølging</h2>
            {gruppert ? (
              <GruppertSaksliste
                grupper={grupper}
                enkeltstaende={enkeltstaendeSaker.map(kortData)}
                antallKreditorer={antallKreditorer}
              />
            ) : (
              <AktivSaksliste
                gruppe="trenger handling"
                saker={aktiveSortert.map(kortData)}
              />
            )}
          </div>
        </SekvensDel>
      )}
      {venterSortert.length > 0 && (
        <SekvensDel>
          <div className="mt-seksjon">
            <h2 className="seksjonstittel mb-gruppe text-blekk">Venter på svar</h2>
            <AktivSaksliste
              gruppe="venter på svar"
              saker={venterSortert.map(kortData)}
            />
          </div>
        </SekvensDel>
      )}
      {avsluttede.length > 0 && (
        <SekvensDel>
          <div className="mt-seksjon">
            <h2 className="seksjonstittel mb-gruppe text-blekk">Avsluttet</h2>
            <AvsluttedeListe saker={avsluttede.map(kortData)} />
          </div>
        </SekvensDel>
      )}
      </Sekvens>

      <div className="mt-5 flex justify-center">
        <Link
          href="/krav/ny"
          className="trykk flex min-h-11 items-center gap-1.5 px-2 text-hjelp font-medium text-dempet transition hover:text-blekk"
        >
          <Plus className="size-4" aria-hidden />
          Opprett krav manuelt
        </Link>
      </div>
    </Skjermramme>
  );
}
