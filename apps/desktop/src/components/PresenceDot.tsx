import { statusColors, statusLabels } from "../lib/utils";

const SIZES = {
  sm: "h-2.5 w-2.5 border-2 -bottom-0.5 -right-0.5",
  md: "h-3 w-3 border-2 -bottom-0.5 -right-0.5",
  lg: "h-3.5 w-3.5 border-2 -bottom-0.5 -right-0.5",
  card: "h-4 w-4 border-[3px] bottom-0.5 right-0.5",
  xl: "h-5 w-5 border-[3px] bottom-0.5 right-0.5",
};

/** Punto de estado sobre un avatar. `ring` es el color del fondo donde va el avatar. */
export default function PresenceDot({ status, size = "md", ring }: {
  status: string | undefined;
  size?: keyof typeof SIZES;
  ring: string;
}) {
  const shown = status && statusColors[status] ? status : "offline";
  return (
    <span
      title={statusLabels[shown]}
      className={`absolute rounded-full transition-colors duration-300 ${SIZES[size]} ${statusColors[shown]}`}
      style={{ borderColor: ring }}
    />
  );
}
