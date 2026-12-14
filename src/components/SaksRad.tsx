import type { Ref } from "react";
import { KreditorAvatar } from "@/components/KreditorAvatar";
import { dagerTil } from "@/lib/dato";
import { fristChipTekst } from "@/lib/frist";
import { formaterBelop } from "@/lib/format";
import { STADIUM_ETIKETT, type Stadium } from "@/lib/gjeld";

/** Flagget for alt appen har funnet som kan være feil. Samme ord overalt. */
export function MuligFeilFlagg() {
  return (
    <span className="rounded-full bg-finding-bg px-2 py-0.5 text-meta font-semibold text-finding">
      Mulig feil
    </span>
  );
}

/**
 * Saksraden på Hjem og Saker. Linje 1: kreditor og beløp. Linje 2: brevtype.
 * Linje 3, bare når det er noe å melde: frist (rødt) og «Mulig feil».
 * Status («Venter på svar» o.l.) står i seksjonsoverskriften, aldri her.
 * Hvilke flagg en sak får, avgjøres av saksMerker (lib/oversikt.ts).
 */
export function SaksRad({
  navn,
  belop,
  stadium,
  saksnummer = null,
  frist = null,
  muligFeil = false,
  utfall = null,
  avatar = true,
  dempet = false,
  navnRef,
  belopRef,
}: {
  navn: string;
  belop: number | null;
  stadium: Stadium | null;
  /** Vises etter brevtypen der flere saker fra samme kreditor står samlet. */
  saksnummer?: string | null;
  /** Fristdato (YYYY-MM-DD) når den er nær eller utløpt. */
  frist?: string | null;
  muligFeil?: boolean;
  /** Utfallet på en avsluttet sak. */
  utfall?: { tekst: string; medhold: boolean } | null;
  avatar?: boolean;
  dempet?: boolean;
  navnRef?: Ref<HTMLSpanElement>;
  belopRef?: Ref<HTMLSpanElement>;
}) {
  const etikett = stadium ? STADIUM_ETIKETT[stadium] : null;
  const linje2 = [
    etikett ? etikett.charAt(0).toUpperCase() + etikett.slice(1) : null,
    saksnummer ? `Sak #${saksnummer}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const belopTekst = formaterBelop(belop);

  return (
    <span className="flex w-full items-center gap-3">
      {avatar && <KreditorAvatar navn={navn} className="size-11 text-[17px]" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span ref={navnRef} className="line-clamp-2 min-w-0 text-[17px] font-semibold text-blekk">
            {navn}
          </span>
          {belopTekst && (
            <span
              ref={belopRef}
              className={`shrink-0 text-[17px] font-bold tabular-nums ${dempet ? "text-dempet" : "text-blekk"}`}
            >
              {belopTekst} kr
            </span>
          )}
        </span>
        {linje2 && <span className="block text-[14px] text-dempet">{linje2}</span>}
        {utfall && (
          <span className={`block text-[14px] ${utfall.medhold ? "font-semibold text-gull" : "text-dempet"}`}>
            {utfall.tekst}
          </span>
        )}
        {(frist || muligFeil) && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            {frist && (
              <span className="rounded-full bg-dom-rod-bg px-2 py-0.5 text-meta font-semibold text-dom-rod">
                {fristChipTekst(dagerTil(frist))}
              </span>
            )}
            {muligFeil && <MuligFeilFlagg />}
          </span>
        )}
      </span>
    </span>
  );
}
