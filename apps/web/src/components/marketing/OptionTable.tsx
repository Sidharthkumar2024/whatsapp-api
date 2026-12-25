import { Check, HelpCircle, Minus, Plus, Wrench, X } from "lucide-react";

export type Mark = "yes" | "no" | "partly" | "build" | "addon" | "unstated";
export type Cell = Mark | [Mark, string];
export type OptionRow = { feature: string; cells: readonly Cell[] };

const MARK: Record<Mark, { label: string; Icon: typeof Check; tone: string }> = {
  yes: { label: "Yes", Icon: Check, tone: "bg-[#e7f4dc] text-[#2e5a12]" },
  no: { label: "No", Icon: X, tone: "bg-[#f9e3e3] text-[#8a1f1f]" },
  partly: { label: "Partly", Icon: Minus, tone: "bg-[#fdf1d8] text-[#7a5410]" },
  addon: { label: "Paid extra", Icon: Plus, tone: "bg-[#fdf1d8] text-[#7a5410]" },
  unstated: { label: "Not stated", Icon: HelpCircle, tone: "bg-[#eef1ef] text-[#4b5563]" },
  build: { label: "Build it", Icon: Wrench, tone: "bg-[#ecebff] text-[#3d3591]" },
};

function CellView({ cell }: { cell: Cell }) {
  const [mark, note] = Array.isArray(cell) ? cell : [cell, undefined];
  const { label, Icon, tone } = MARK[mark];
  return (
    <div>
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${tone}`}>
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />{label}
      </span>
      {note && <p className="mt-1 text-xs leading-5 text-[#6c6c78]">{note}</p>}
    </div>
  );
}

/** One table on wide screens, one card per row on phones. */
export function OptionTable({ caption, columns, rows, textRow }: {
  caption: string; columns: readonly string[]; rows: readonly OptionRow[]; textRow?: { label: string; values: readonly string[] };
}) {
  return (
    <>
          {/* Phones: one card per feature instead of a wide table. */}
          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <li key={row.feature} className="rounded-2xl border border-[#e4e4eb] bg-white p-4">
                <h3 className="font-bold text-[#17171f]">{row.feature}</h3>
                <dl className="mt-3 space-y-2.5">
                  {row.cells.map((cell, i) => (
                    <div key={i} className={`grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-3 rounded-xl p-2 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>
                      <dt className={`text-sm ${i === 0 ? "font-bold text-[#34571b]" : "text-[#3f3f49]"}`}>{columns[i]}</dt>
                      <dd><CellView cell={cell} /></dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
            {textRow && <li className="rounded-2xl border border-[#e4e4eb] bg-white p-4">
              <h3 className="font-bold text-[#17171f]">{textRow.label}</h3>
              <dl className="mt-3 space-y-2.5">
                {textRow.values.map((c, i) => (
                  <div key={c} className={`grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-3 rounded-xl p-2 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>
                    <dt className={`text-sm ${i === 0 ? "font-bold text-[#34571b]" : "text-[#3f3f49]"}`}>{columns[i]}</dt>
                    <dd className="text-sm text-[#3f3f49]">{c}</dd>
                  </div>
                ))}
              </dl>
            </li>}
          </ul>
          <div className="hidden overflow-x-auto rounded-[20px] border border-[#e4e4eb] bg-white md:block">
            <table className="w-full min-w-[880px] border-collapse text-left text-sm">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr className="border-b border-[#e4e4eb] bg-[#fbfcf8]">
                  <th scope="col" className="w-[26%] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#6c6c78]">Feature</th>
                  {columns.map((c, i) => (
                    <th key={c} scope="col" className={`px-4 py-3 font-bold ${i === 0 ? "text-[#34571b]" : "text-[#17171f]"}`}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf2]">
                {rows.map((row) => (
                  <tr key={row.feature} className="align-top">
                    <th scope="row" className="px-4 py-3 font-semibold text-[#17171f]">{row.feature}</th>
                    {row.cells.map((cell, i) => (
                      <td key={i} className={`px-4 py-3 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}><CellView cell={cell} /></td>
                    ))}
                  </tr>
                ))}
                {textRow && <tr className="align-top">
                  <th scope="row" className="px-4 py-3 font-semibold text-[#17171f]">{textRow.label}</th>
                  {textRow.values.map((c, i) => <td key={c} className={`px-4 py-3 text-sm text-[#3f3f49] ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>{c}</td>)}
                </tr>}
              </tbody>
            </table>
          </div>
    </>
  );
}
