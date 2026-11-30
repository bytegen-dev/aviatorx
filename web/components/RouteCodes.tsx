import { LuArrowRight } from "react-icons/lu";

/** "JFK [icon] LHR": airport codes with an icon between them (no typed arrow characters). */
export default function RouteCodes({ from, to }: { from: string; to: string }) {
  return (
    <span className="routecodes">
      {from}
      <LuArrowRight size={14} aria-label="to" />
      {to}
    </span>
  );
}
