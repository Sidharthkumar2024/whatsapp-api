import { CheckCircle2 } from "lucide-react";

export function CheckList({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-sm leading-6 text-[#555560]">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none text-[#34571b]" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
