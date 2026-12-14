import { NavLenke as Link } from "@/components/NavLenke";
import { createClient } from "@/lib/supabase/server";
import {
  Skjermramme,
  Kort,
  Primærknapp,
  Belop,
  Sekvens,
  SekvensDel,
  Heltekort,
} from "@/components/ui";
import { ChevronRight } from "lucide-react";
import { HjelpKnapp } from "./HjelpKnapp";
import { SaksRad } from "@/components/SaksRad";
import { formaterDagManed, idagOslo } from "@/lib/dato";
import { leggTilDager, stotterUtkast, type Stadium } from "@/lib/gjeld";
import type { SakStatus, SakUtfall } from "@/lib/types";
import { ProfilKnapp } from "@/components/ProfilKnapp";
import { initialerFra } from "@/lib/tint";
import {
  muligAvvikTotal,
  nyesteBrevPerSak,
  saksGrupper,
  saksMerker,
  utestaaendeTotal,
} from "@/lib/oversikt";
import { kanViseSeier, rangerSaker, relevantFrist } from "@/lib/prioritet";
import {
  OPPFOLGING_DAGER_GRENSE,
  dagerTilOppfolging,
  oppfolgingTilstand,
} from "@/lib/oppfolging";

type SakKobling = {
  id: string;
  kreditor: string | null;
  tittel: string;
  belop_totalt: number | null;
  stadium: Stadium | null;
  status: SakStatus;
  utfall?: SakUtfall | null;
  hovedstol_avvik?: unknown[] | null;
};

type AapenFrist = {
  id: string;
  sak_id: string;
  brev_id: string | null;
  tittel: string;
  forfallsdato: string;
  saker: SakKobling | null;
};

const ANDRE_SAKER_MAKS = 3;


const navnPa = (x: SakKobling) => x.kreditor ?? x.tittel;

export default async function HjemPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const varslerPa = user?.user_metadata?.varsler_paa !== false;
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
          "id, kreditor, tittel, belop_totalt, stadium, status, utfall, sist_endret, hovedstol_avvik",
        )
        .order("sist_endret", { ascending: false }),
      supabase
        .from("frister")
        .select(
          "id, sak_id, brev_id, tittel, forfallsdato, saker(id, kreditor, tittel, belop_totalt, stadium, status, utfall)",
        )
        .eq("fullfort", false),
      // Nyeste brev per sak (alvorsgrensen, §B.5) — ÉN spørring, ingen N+1.
      supabase
        .from("brev")
        .select("id, sak_id, opprettet, alvorlig, brevdato")
        .order("opprettet", { ascending: false }),
    ]);

  const saker = (sakData ?? []) as (SakKobling & { sist_endret: string })[];
  // Verken markerLost eller markerUtkastSendt lukker sakens åpne frister
  // automatisk når status endres — filtrer bort frister som tilhører en sak
  // som ikke lenger er aktiv, så en gjenglemt frist ikke overstyrer «venter
  // på svar» eller drar en løst sak tilbake på heltekortet.
  const frister = ((fristData ?? []) as unknown as AapenFrist[]).filter(
    (f) => f.saker?.status === "aktiv",
  );

  frister.sort((a, b) => {
    if (a.forfallsdato !== b.forfallsdato)
      return a.forfallsdato < b.forfallsdato ? -1 : 1;
    return (b.saker?.belop_totalt ?? 0) - (a.saker?.belop_totalt ?? 0);
  });

  const harKrav = saker.length > 0;
  const aktiveSaker = saker.filter((s) => s.status !== "fullfort");

  const idag = idagOslo();

  // Viktigste sak og rekkefølgen på resten: én felles, testet regel
  // (lib/prioritet.ts). Alvorlighet og kommende frister går foran gamle frister.
  const rangert = rangerSaker(saker, frister, brevData ?? [], idag);
  const topp = rangert[0] ?? null;
  const topFrist = topp?.frist ?? null;
  const topSak: SakKobling | null = topp?.sak ?? null;
  const venter = !!topSak && topSak.status === "venter_pa_svar" && !topFrist;
  const topSakAlvorlig = topp?.alvorlig ?? false;

  // Kun visning i ventekortet, uten å endre rangering eller varslingsgrunnlag.
  const venterFrist = venter && topSak ? relevantFrist(
    ((fristData ?? []) as unknown as AapenFrist[]).filter(f => f.sak_id === topSak.id),
    (brevData ?? []).filter(b => b.sak_id === topSak.id), idag,
  )?.frist : null;

  // Ventetid som synlig aktivitet (§5). Samme definisjon av «siste
  // aktivitet» som krav-detalj/cron-en: nyeste av (utkast.sendt_at,
  // brev.opprettet).
  let paminnelsesDato: string | null = null;
  if (venter && topSak) {
    const brevOpprettetDatoer = (brevData ?? [])
      .filter((b) => b.sak_id === topSak.id)
      .map((b) => b.opprettet);
    const { data: utkastData } = await supabase
      .from("utkast")
      .select("sendt_at")
      .eq("sak_id", topSak.id)
      .not("sendt_at", "is", null);
    const sisteAktivitet = [
      ...(utkastData ?? []).map((u) => u.sendt_at as string),
      ...brevOpprettetDatoer,
    ]
      .sort()
      .at(-1);
    if (sisteAktivitet) {
      const { data: oppfolging } = await supabase
        .from("sendte_oppfolginger")
        .select("sak_id")
        .eq("sak_id", topSak.id)
        .maybeSingle();
      const tilstand = oppfolgingTilstand(
        dagerTilOppfolging(sisteAktivitet, new Date()),
        !!oppfolging,
      );
      // Bare en dato vi faktisk kan love: påminnelser på, og ikke passert.
      if (varslerPa && (tilstand.type === "kommer" || tilstand.type === "i_dag")) {
        paminnelsesDato = leggTilDager(sisteAktivitet.slice(0, 10), OPPFOLGING_DAGER_GRENSE);
      }
    }
  }

  // Seier: nyeste sak er løst med medhold, og ingen saker er åpne. Kortet
  // skal aldri ta plassen til en sak som krever oppmerksomhet.
  const seierSak = kanViseSeier(saker) ? saker[0] : null;

  // Nyeste brev med gebyrsjekk for alle åpne saker i ÉN spørring (ingen N+1).
  // Sorteringen (brevdato synkende, så opprettet) gjøres i nyesteBrevPerSak.
  const aapneIder = aktiveSaker.map((x) => x.id);
  const { data: sjekkData } = aapneIder.length
    ? await supabase
        .from("brev")
        .select("id, sak_id, brevdato, opprettet, alvorlig, gebyrsjekk")
        .in("sak_id", aapneIder)
    : { data: [] };
  const sjekkBrev = (sjekkData ?? []) as {
    id: string;
    sak_id: string;
    brevdato: string | null;
    opprettet: string;
    alvorlig: boolean | null;
    gebyrsjekk: unknown;
  }[];
  const nyesteBrev = nyesteBrevPerSak(sjekkBrev);

  // Totalen øverst (R8), og flaggene på radene: samme regel som på Saker.
  const utestaaende = utestaaendeTotal(saker);
  const merker = saksMerker(saker, (fristData ?? []) as unknown as AapenFrist[], sjekkBrev, idag);
  // Saken med størst gebyravvik avgjør om «Lag svar» tilbys.
  const avvik = muligAvvikTotal(saker, nyesteBrev);

  // «Andre saker»: samme rangering som toppsaken. En sak med mulig feil kuttes
  // aldri bort, så tallet øverst stemmer med flaggene på siden.
  const andreSaker = rangert
    .slice(1)
    .filter((r, i) => i < ANDRE_SAKER_MAKS || merker.get(r.sak.id)?.muligFeil);
  const andre = saksGrupper(andreSaker.map((r) => r.sak));
  const medMuligFeil = [...(topp ? [topp] : []), ...andreSaker]
    .map((r) => r.sak)
    .filter((s) => merker.get(s.id)?.muligFeil);

  const kortEtikett = topSakAlvorlig ? "Viktig" : venter ? "Venter på svar" : "Trenger oppfølging";

  const rad = (x: SakKobling) => (
    <SaksRad
      navn={navnPa(x)}
      belop={x.belop_totalt}
      stadium={x.stadium}
      {...merker.get(x.id)}
    />
  );

  const forstegang = !harKrav;

  return (
    <Skjermramme className="pt-3" animerInn={false}>
      <Sekvens>
      <SekvensDel>
        <div className="flex justify-end">
          <ProfilKnapp initialer={initialer} className="-mr-1" />
        </div>
      </SekvensDel>

      {harKrav && (
        <SekvensDel>
          <div className="mt-2 flex flex-col items-center text-center">
            <p className="text-[15px] text-dempet">Utestående krav</p>
            <p className="mt-1.5">
              <Belop
                verdi={utestaaende}
                className="text-[44px] font-bold leading-none tracking-[-0.02em] tabular-nums text-blekk"
              />
            </p>
            {medMuligFeil.length > 0 && (
              <Link
                href={`/krav/${medMuligFeil[0].id}`}
                className="trykk mt-3 inline-flex min-h-11 items-center gap-1 rounded-full bg-finding-bg px-3.5 text-[13px] font-semibold text-finding focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-finding"
              >
                Mulig feil: {medMuligFeil.length}
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
          </div>
        </SekvensDel>
      )}

      <SekvensDel>
        <div className="mt-6">
          {forstegang ? (
            <Heltekort
              etikett="Kom i gang"
              knapp={
                <Primærknapp href="/legg-til-brev" variant="lys">
                  Legg til brev
                </Primærknapp>
              }
            >
              <p className="tittel-s mt-2">Forstå brevet ditt</p>
            </Heltekort>
          ) : seierSak ? (
            <Heltekort
              etikett="Medhold"
              variant="gull"
              href={`/krav/${seierSak.id}`}
              knapp={
                <Primærknapp href={`/krav/${seierSak.id}/del`} variant="gull">
                  Del resultatet
                </Primærknapp>
              }
            >
              <div className="mt-3">
                <SaksRad
                  navn={navnPa(seierSak)}
                  belop={seierSak.belop_totalt}
                  stadium={seierSak.stadium}
                  utfall={{ tekst: "Medhold – kravet er frafalt", medhold: true }}
                />
              </div>
            </Heltekort>
          ) : !topSak ? (
            <Kort>
              <p className="text-brod leading-relaxed text-blekk">
                Ingen aktive saker akkurat nå.
              </p>
              <div className="mt-4">
                <Primærknapp href="/legg-til-brev" variant="rolig">
                  Legg til brev
                </Primærknapp>
              </div>
            </Kort>
          ) : topSakAlvorlig ? (
            <Heltekort
              etikett="Viktig"
              href={`/krav/${topSak.id}`}
              knapp={
                <Primærknapp href={`/krav/${topSak.id}`} variant="lys">
                  Se hva du bør gjøre
                </Primærknapp>
              }
            >
              <div className="mt-3">
                {rad(topSak)}
              </div>
              <p className="mt-3 text-[14px] font-semibold text-helt-tekst">Alvorlig varsel</p>
            </Heltekort>
          ) : venter ? (
            <Heltekort
              etikett="Venter på svar"
              href={`/krav/${topSak.id}`}
              knapp={
                <Primærknapp href={`/legg-til-brev?krav=${topSak.id}`} variant="lys">
                  Legg til svarbrev
                </Primærknapp>
              }
            >
              <div className="mt-3">
                {rad(topSak)}
              </div>
              {venterFrist && (
                <p className="mt-3 text-[14px] text-helt-tekst">
                  {venterFrist.tittel} · <span className="font-semibold tabular-nums">{formaterDagManed(venterFrist.forfallsdato)}</span>
                </p>
              )}
              {paminnelsesDato && (
                <p className="mt-1 text-[13px] text-helt-dempet">
                  Vi minner deg på saken {formaterDagManed(paminnelsesDato)}.
                </p>
              )}
            </Heltekort>
          ) : (
            <Heltekort
              etikett="Trenger oppfølging"
              href={`/krav/${topSak.id}`}
              knapp={
                // «Lag svar» bare når det finnes et funn å svare med; ellers
                // inn i saken først, der valgene forklares.
                (avvik.stortSakId === topSak.id) && stotterUtkast(topSak.stadium ?? null) ? (
                  <Primærknapp
                    href={`/krav/${topSak.id}/utkast?type=innsigelse`}
                    variant="lys"
                  >
                    Lag svar
                  </Primærknapp>
                ) : (
                  <Primærknapp href={`/krav/${topSak.id}`} variant="lys">
                    Se hva du kan gjøre
                  </Primærknapp>
                )
              }
            >
              <div className="mt-3">
                {rad(topSak)}
              </div>
            </Heltekort>
          )}
        </div>
      </SekvensDel>

      {/* Andre saker rett etter hovedkortet, gruppert som på Saker. */}
      {andreSaker.length > 0 && (
        <SekvensDel>
          {(
            [
              ["Trenger oppfølging", andre.trengerHandling],
              ["Venter på svar", andre.venter],
            ] as const
          ).map(
            ([tittel, liste]) =>
              liste.length > 0 && (
                // Kortet over har samme overskrift: ikke gjenta den.
                <div key={tittel} className={tittel === kortEtikett ? "mt-4" : "mt-6"}>
                  {tittel !== kortEtikett && (
                    <h2 className="seksjonstittel mb-gruppe text-blekk">{tittel}</h2>
                  )}
                  <ul className="rounded-helt border border-kant bg-flate px-4 py-1 [&>li+li]:border-t [&>li+li]:border-strek">
                    {liste.map((x) => (
                      <li key={x.id}>
                        <Link href={`/krav/${x.id}`} className="trykk flex min-h-[64px] items-center py-3">
                          {rad(x)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ),
          )}
          <div className="mt-1 flex justify-center">
            <Link
              href="/krav"
              className="trykk inline-flex min-h-11 items-center px-3 text-hjelp font-semibold text-dempet transition hover:text-blekk"
            >
              Se alle
            </Link>
          </div>
        </SekvensDel>
      )}

      {forstegang && (
        <SekvensDel>
          {/* Førstegangstilstand: hva som skjer, ingen tom saksoversikt. */}
          <h2 className="seksjonstittel mt-seksjon text-blekk">Slik fungerer det</h2>
          <ol className="mt-gruppe flex flex-col gap-3">
            {[
              "Legg til brevet.",
              "Sjekk opplysningene.",
              "Velg neste steg.",
            ].map((steg, i) => (
              <li key={steg} className="flex items-center gap-3 text-brod text-blekk">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-flate-2 text-hjelp font-bold tabular-nums">
                  {i + 1}
                </span>
                {steg}
              </li>
            ))}
          </ol>
          <div className="mt-5 flex justify-center">
            <HjelpKnapp variant="lenke" />
          </div>
        </SekvensDel>
      )}
      </Sekvens>
    </Skjermramme>
  );
}
