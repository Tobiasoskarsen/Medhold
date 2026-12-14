/**
 * Den runde initial-sirkelen for en kreditor. Samme nøytrale bakgrunn for alle.
 * Rent dekor: navnet står ved siden av.
 */
export function KreditorAvatar({
  navn,
  className = "size-11 text-[17px]",
}: {
  navn: string;
  className?: string;
}) {
  const initial = navn.trim().charAt(0).toLocaleUpperCase("nb-NO") || "?";
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-bold bg-flate-2 text-blekk ${className}`}
    >
      {initial}
    </span>
  );
}
