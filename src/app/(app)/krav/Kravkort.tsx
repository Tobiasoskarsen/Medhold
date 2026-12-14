"use client";

import { useRef, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { SaksRad } from "@/components/SaksRad";
import { UTFALL_ETIKETT, type SakStatus, type SakUtfall } from "@/lib/types";
import type { Stadium } from "@/lib/gjeld";
import { DELT_OVERGANG_NOKKEL, PENDING_OPASITET } from "@/lib/bevegelse";
import { useViewOvergang } from "@/components/ViewOvergang";
import { useTrykkFeedback } from "@/lib/useTrykkFeedback";

/**
 * Én rad i kravlisten: lenken rundt den felles SaksRad. Ved trykk settes
 * `view-transition-name` på nettopp dette kortets navn/beløp (så KUN de morfer
 * til krav-detaljens header), et flagg som forteller detaljens beløp at det kom
 * via en delt overgang, og navigasjonen kjøres i en View-Transition (Motion2 §1).
 *
 * `delNavn`: navnet deler view-transition-name med krav-detaljens H1 KUN når
 * tekstene er garantert like (ingen opprinnelig_kreditor).
 */
export function Kravkort({
  id,
  navn,
  delNavn,
  belop,
  stadium,
  frist,
  muligFeil,
  status,
  utfall,
}: {
  id: string;
  navn: string;
  delNavn: boolean;
  belop: number | null;
  stadium: Stadium | null;
  frist: string | null;
  muligFeil: boolean;
  status: SakStatus;
  utfall: SakUtfall | null;
  /** Kun lokal søking i data som allerede er hentet for brukeren. */
  saksnummer?: string | null;
}) {
  const router = useRouter();
  const { start } = useViewOvergang();
  const { aktiv, start: startTrykk } = useTrykkFeedback();
  const navnRef = useRef<HTMLSpanElement>(null);
  const belopRef = useRef<HTMLSpanElement>(null);
  const href = `/krav/${id}`;
  const avsluttet = status === "fullfort";

  function klikk(e: MouseEvent<HTMLAnchorElement>) {
    // La modifiserte klikk (ny fane osv.) gå som vanlig.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
      return;
    e.preventDefault();

    // Navngi de delte elementene FØR overgangen tar gammel-snapshot.
    if (delNavn && navnRef.current)
      navnRef.current.style.viewTransitionName = `sak-navn-${id}`;
    if (belopRef.current)
      belopRef.current.style.viewTransitionName = `sak-belop-${id}`;

    try {
      sessionStorage.setItem(DELT_OVERGANG_NOKKEL, "1");
    } catch {
      /* privat modus e.l. — ignorer */
    }

    start(() => router.push(href));
  }

  return (
    <a
      href={href}
      onClick={klikk}
      onPointerDown={startTrykk}
      className="trykk flex min-h-[68px] items-center gap-3 py-3"
      style={{
        opacity: aktiv ? PENDING_OPASITET : undefined,
        transitionProperty: "opacity",
        transitionDuration: "var(--bevegelse-hurtig)",
        transitionTimingFunction: "var(--bevegelse-easing)",
      }}
    >
      <SaksRad
        navn={navn}
        belop={belop}
        stadium={stadium}
        frist={frist}
        muligFeil={muligFeil}
        dempet={avsluttet}
        utfall={
          avsluttet && utfall
            ? {
                tekst: utfall === "medhold" ? "Medhold – kravet er frafalt" : UTFALL_ETIKETT[utfall],
                medhold: utfall === "medhold" || utfall === "delvis_medhold",
              }
            : null
        }
        navnRef={navnRef}
        belopRef={belopRef}
      />
    </a>
  );
}
