import type { LibraryParagraph } from "@histree/shared-types";
import { useId, useRef, type ReactNode } from "react";

/** Use code points: rare CJK characters must not shift any later cell boundary. */
function Fragment({
  paragraph,
  start,
  end,
  query,
}: {
  paragraph: LibraryParagraph;
  start: number;
  end: number;
  query: string;
}) {
  const points = Array.from(paragraph.content);
  const ranges: Array<[number, number]> = [];
  if (query)
    for (let offset = 0; offset < paragraph.content.length; ) {
      const found = paragraph.content.indexOf(query, offset);
      if (found < 0) break;
      const left = Array.from(paragraph.content.slice(0, found)).length;
      const right = left + Array.from(query).length;
      if (left < end && right > start)
        ranges.push([Math.max(left, start), Math.min(right, end)]);
      offset = found + query.length;
    }
  const output: ReactNode[] = [];
  let cursor = start;
  for (const [left, right] of ranges) {
    output.push(points.slice(cursor, left).join(""));
    output.push(<mark key={left}>{points.slice(left, right).join("")}</mark>);
    cursor = right;
  }
  output.push(points.slice(cursor, end).join(""));
  return <>{output}</>;
}

function YearSources({
  year,
  children,
  count,
  deferred,
}: {
  year: number;
  children: ReactNode;
  count: number;
  deferred: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return (
    <>
      <button
        className="library-year-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={`公元${year}年原文与关联${count ? `，${count}条出处` : ""}${deferred ? "，待考" : ""}`}
        onClick={() => dialog.current?.showModal()}
      >
        原文与关联
        {count > 0 && <span>{count} 条出处</span>}
        {deferred && <span>待考</span>}
      </button>
      <dialog ref={dialog} className="library-year-sources" aria-labelledby={title}>
        <header>
          <h3 id={title}>公元{year}年 · 原文与关联</h3>
          <button type="button" onClick={() => dialog.current?.close()}>关闭</button>
        </header>
        {children}
      </dialog>
    </>
  );
}

export function LibraryTable({
  paragraphs,
  headers,
  contexts = {},
  target,
  quote,
  query,
  renderLinks,
}: {
  paragraphs: LibraryParagraph[];
  headers: LibraryParagraph[];
  contexts?: Record<string, LibraryParagraph>;
  target: string;
  quote: string;
  query: string;
  renderLinks: (paragraph: LibraryParagraph) => ReactNode;
}) {
  const table = paragraphs[0].table_row!;
  const council = /^qing-shigao-v17[67]$/.test(table.table_id);
  const qingOffices = council || /^qing-shigao-v17[45]$/.test(table.table_id);
  const actual = new Map(paragraphs.map((p) => [p.id, p]));
  const headerRows = headers.map((p) => actual.get(p.id) || p);
  const bodyRows = paragraphs.filter((p) => !p.table_row!.is_header);
  function rows(items: LibraryParagraph[], heading: boolean) {
    const grouped = new Map<number, LibraryParagraph[]>();
    for (const p of items) {
      const row = p.table_row!.row_index;
      grouped.set(row, [...(grouped.get(row) || []), p]);
    }
    const anchors = new Set<string>();
    const occupied = new Map<number, number>();
    return [...grouped].map(([rowIndex, parts], order) => {
      const layout = parts[0].table_row!;
      const cells: ReactNode[] = [];
      let column = 0;
      const carry = !heading
        ? (layout.context_cells || []).filter(
            (cell) =>
              (occupied.get(cell.column) ?? -1) < rowIndex &&
              contexts[cell.paragraph_id],
          )
        : [];
      for (const cell of carry) {
        const source = contexts[cell.paragraph_id];
        cells.push(
          <td
            key={`carry-${cell.column}`}
            colSpan={cell.colspan}
            rowSpan={cell.rowspan}
            className="library-table-first"
          >
            <div className="library-table-year">
              <Fragment
                paragraph={source}
                start={cell.start}
                end={cell.end}
                query={query}
              />
              {layout.calendar_year && (
                <small className="library-table-calendar">
                  公元{layout.calendar_year}年
                </small>
              )}
              {layout.calendar_note && (
                <small className="library-table-note">
                  {layout.calendar_note}
                </small>
              )}
            </div>
          </td>,
        );
        for (let c = cell.column; c < cell.column + cell.colspan; c++)
          occupied.set(c, rowIndex + cell.rowspan - 1);
        column = cell.column + cell.colspan;
      }
      for (const [
        index,
        [at, colspan, rowspan, header],
      ] of layout.cells.entries()) {
        while (column < at) {
          if ((occupied.get(column) ?? -1) < rowIndex)
            cells.push(<td key={`empty-${column}`} />);
          column++;
        }
        const Tag = heading || header ? "th" : "td";
        cells.push(
          <Tag
            key={index}
            colSpan={colspan}
            rowSpan={rowspan}
            scope={heading ? "col" : header ? "row" : undefined}
            className={at === 0 && (!council || colspan === 1) ? "library-table-first" : undefined}
          >
            <div
              className={
                at === 0 && layout.calendar_year
                  ? "library-table-year"
                  : undefined
              }
            >
              {parts.flatMap((p) =>
                p
                  .table_row!.fragments.filter(([cell]) => cell === index)
                  .map(([, start, end], i) => {
                    const needle =
                      target === p.id && quote && p.content.includes(quote)
                        ? quote
                        : query;
                    const found = needle ? p.content.indexOf(needle) : -1;
                    const focus =
                      found >= 0
                        ? Array.from(p.content.slice(0, found)).length
                        : p.table_row!.fragments[0][1];
                    const focusFragment = p.table_row!.fragments.find(
                      ([, , right]) => right > focus,
                    );
                    const anchor =
                      actual.has(p.id) &&
                      !anchors.has(p.id) &&
                      start === focusFragment?.[1];
                    if (anchor) anchors.add(p.id);
                    return (
                      <span
                        key={`${p.id}-${i}`}
                        id={anchor ? `paragraph-${p.id}` : undefined}
                        className={`library-table-fragment ${p.id === target ? "is-target" : ""}`}
                      >
                        <Fragment
                          paragraph={p}
                          start={start}
                          end={end}
                          query={
                            target === p.id &&
                            quote &&
                            p.content.includes(quote)
                              ? quote
                              : query
                          }
                        />
                      </span>
                    );
                  }),
              )}
              {at === 0 && layout.calendar_year && (
                <small className="library-table-calendar">
                  公元{layout.calendar_year}年
                </small>
              )}
              {at === 0 && layout.calendar_note && (
                <small className="library-table-note">
                  {layout.calendar_note}
                </small>
              )}
            </div>
          </Tag>,
        );
        for (let c = at; c < at + colspan; c++)
          occupied.set(c, rowIndex + rowspan - 1);
        column = at + colspan;
      }
      while (column < table.columns) {
        if ((occupied.get(column) ?? -1) < rowIndex)
          cells.push(<td key={`empty-${column}`} />);
        column++;
      }
      if (!heading) {
        const deferred = parts.some((p) => p.review?.disposition === "deferred");
        const originals = parts.map((p) => (
          <div key={p.id}>
            <pre>{p.content}</pre>
            {p.review?.disposition === "deferred" && <p>{p.review.reason}</p>}
            {renderLinks(p)}
          </div>
        ));
        cells.push(
          <td key="original" className="library-table-original">
            {qingOffices && layout.calendar_year ? (
              <YearSources
                key={parts[0].id}
                year={layout.calendar_year}
                count={parts.reduce((n, p) => n + (p.related_claim_count ?? 0), 0)}
                deferred={deferred}
              >
                {originals}
              </YearSources>
            ) : (
              <details>
                <summary>原文与关联{deferred && <span> · 待考</span>}</summary>
                {originals}
              </details>
            )}
          </td>,
        );
      } else if (order === 0)
        cells.push(
          <th key="original" rowSpan={grouped.size} scope="col">
            原文与关联
          </th>,
        );
      return (
        <tr
          key={rowIndex}
          className={
            parts.some((p) => p.id === target) ? "is-target" : undefined
          }
        >
          {cells}
        </tr>
      );
    });
  }
  return (
    <section className="library-table-block" aria-label={table.caption}>
      <p className="library-table-hint">
        {council
          ? "年分行保留原文。下方各行左侧补显示所属年号、干支和公元年，月日沿用原历。"
          : qingOffices
          ? "公元年按年号对照，月日沿用原历。空栏表示原表未列文字。点“原文与关联”查看原文、人物和事件。"
          : "左右滑动对照各列；点“原文与关联”查看逐字原文和相关条目。"}
      </p>
      <div
        className="library-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${table.caption}，可横向滚动`}
      >
        <table
          className="library-table"
          style={{
            minWidth: council ? "35rem" : qingOffices ? "48rem" : table.columns > 2 ? `${table.columns * 10}rem` : "100%",
          }}
        >
          <caption>{table.caption}</caption>
          {qingOffices && (
            <colgroup>
              <col style={{ width: "9rem" }} />
              <col />
              {!council && <col style={{ width: "27%" }} />}
              <col style={{ width: "7rem" }} />
            </colgroup>
          )}
          {headerRows.length > 0 && <thead>{rows(headerRows, true)}</thead>}
          {headerRows.length === 0 && table.column_labels && (
            <thead>
              <tr>
                {table.column_labels.map((label, i) => (
                  <th
                    key={label}
                    scope="col"
                    className={i === 0 ? "library-table-first" : undefined}
                  >
                    {label}
                  </th>
                ))}
                <th scope="col">原文与关联</th>
              </tr>
            </thead>
          )}
          <tbody>{rows(bodyRows, false)}</tbody>
        </table>
      </div>
    </section>
  );
}
