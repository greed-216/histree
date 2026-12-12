import type {
  EvidenceClaim,
  LibraryParagraph,
  PageResult,
  ReadingLink,
} from "@histree/shared-types";
import { useEffect, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { FeedbackButton } from "../components/FeedbackButton";
import { InfiniteScroll } from "../components/InfiniteScroll";
import { LoadState } from "../components/Reading";
import { LibraryContents } from "../components/LibraryContents";
import { LibraryTable } from "../components/LibraryTable";
import { useInfiniteResource } from "../hooks/useInfiniteResource";
import { useResource } from "../hooks/useResource";
import { splitEvidenceNote } from "../lib/evidence";
import type {
  LibraryBook,
  LibraryReading,
  LibrarySection,
} from "../lib/library";
import { libraryPath, sectionTitle } from "../lib/library";
import "../styles/library.css";

function SearchForm({
  books,
  bookKey,
}: {
  books: LibraryBook[];
  bookKey?: string;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  return (
    <form
      className="library-search"
      role="search"
      aria-label="检索史料原文"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const query = new URLSearchParams({
          q: String(fields.get("q") || "").trim(),
        });
        if (fields.get("book")) query.set("book", String(fields.get("book")));
        navigate("/library?" + query);
      }}
    >
      <label>
        <span className="sr-only">搜索范围</span>
        <select name="book" defaultValue={params.get("book") || bookKey || ""}>
          <option value="">全部史书</option>
          {books.map((book) => (
            <option key={book.book_key} value={book.book_key}>
              {book.title}
            </option>
          ))}
        </select>
      </label>
      <label className="library-search-input">
        <span className="sr-only">原文关键词</span>
        <input
          type="search"
          name="q"
          required
          minLength={2}
          maxLength={80}
          defaultValue={params.get("q") || ""}
          placeholder="输入原文中的字句，如：郦商"
        />
      </label>
      <button type="submit">搜索原文</button>
    </form>
  );
}

function Marked({ text, query }: { text: string; query?: string }) {
  if (!query || !text.includes(query)) return <>{text}</>;
  const parts = text.split(query);
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <mark>{query}</mark>}
          {part}
        </span>
      ))}
    </>
  );
}

function AnnotatedOriginal({
  paragraph,
  query,
  enabled,
  annotationLabel,
}: {
  paragraph: LibraryParagraph;
  query: string;
  enabled: boolean;
  annotationLabel: string;
}) {
  const spans = enabled ? paragraph.annotation_spans : undefined;
  // A quote may cross a note boundary: keep the complete highlighted source in that case.
  if (!spans?.length || (query && paragraph.content.includes(query)))
    return <Marked text={paragraph.content} query={query} />;
  const chars = Array.from(paragraph.content);
  const parts = [];
  let cursor = 0;
  for (const [index, [start, end]] of spans.entries()) {
    const note = paragraph.folded_annotations?.[index];
    parts.push(
      <span key={`body-${start}`}>{chars.slice(cursor, start).join("")}</span>,
    );
    parts.push(
      note ? (
        <details key={`note-${start}`} className="library-folded-annotation">
          <summary>{annotationLabel} {note.number}{note.continuation ? "续" : ""}</summary>
          <span className="library-folded-note">
            {note.works.length > 0 && (
              <span className="library-folded-works">
                {note.works.map((work) => `《${work}》`).join("、")}
              </span>
            )}
            {note.text}
          </span>
        </details>
      ) : (
        <small key={`note-${start}`} className="library-inline-annotation">
          {chars.slice(start, end).join("")}
        </small>
      ),
    );
    cursor = end;
  }
  parts.push(<span key="ending">{chars.slice(cursor).join("")}</span>);
  return <>{parts}</>;
}

type SearchResults = {
  query: string;
  page: number;
  has_more: boolean;
  items: Array<{
    id: string;
    book_key: string;
    section_id: string;
    book_title: string;
    section_title: string;
    volume: number | null;
    snippet: string;
  }>;
};
export function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const books = useResource<{ items: LibraryBook[] }>("/library");
  const query = params.get("q")?.trim() || "";
  const request = new URLSearchParams({
    q: query,
    page: params.get("page") || "0",
  });
  if (params.get("book")) request.set("book", params.get("book")!);
  const results = useResource<SearchResults>(
    query.length >= 2 ? "/library/search?" + request : undefined,
  );
  const page = results.data?.page || 0;
  function changePage(next: number) {
    const updated = new URLSearchParams(params);
    updated.set("page", String(next));
    setParams(updated);
  }
  return (
    <div className="library-home">
      <header className="library-hero">
        <p className="eyebrow">循着文字，回到史书</p>
        <h1>史料库</h1>
        <p>按书、卷章阅读，也可以检索原文中的字句。</p>
      </header>
      <LoadState {...books} />
      {books.data && (
        <SearchForm key={params.toString()} books={books.data.items} />
      )}
      {query ? (
        <section className="library-results" aria-label="原文搜索结果">
          <div className="library-results-heading">
            <h2>“{query}”的原文</h2>
            <Link to="/library">返回书目</Link>
          </div>
          <p className="library-hint">
            按原文用字检索，繁简、异体字请分别尝试。
          </p>
          {query.length < 2 ? (
            <p>请输入至少两个字进行检索。</p>
          ) : (
            <LoadState {...results} />
          )}
          {results.data?.items.map((item) => (
            <Link
              className="library-result"
              key={item.id}
              to={libraryPath(
                {
                  book_key: item.book_key,
                  section_id: item.section_id,
                  paragraph_id: item.id,
                },
                undefined,
                query,
              )}
            >
              <h3>
                《{item.book_title}》 ·{" "}
                {sectionTitle({
                  id: item.section_id,
                  title: item.section_title,
                  volume: item.volume,
                })}
              </h3>
              <p>
                <Marked text={item.snippet} query={query} />
              </p>
              <span>在书中阅读 →</span>
            </Link>
          ))}
          {results.data?.items.length === 0 && (
            <p className="library-empty">
              未找到这段文字，可以缩短关键词或更换原文用字。
            </p>
          )}
          {results.data && (
            <nav className="library-pager" aria-label="搜索结果翻页">
              <button
                disabled={page === 0}
                onClick={() => changePage(page - 1)}
              >
                上一页
              </button>
              <span>第 {page + 1} 页</span>
              <button
                disabled={!results.data.has_more}
                onClick={() => changePage(page + 1)}
              >
                下一页
              </button>
            </nav>
          )}
        </section>
      ) : (
        books.data && (
          <>
            <div className="library-shelf-heading">
              <h2>选择一部史书</h2>
              <span>{books.data.items.length} 部</span>
            </div>
            <div className="library-shelf">
              {books.data.items.map((book, i) => (
                <Link
                  to={`/library/${book.book_key}`}
                  key={book.book_key}
                  className="library-book"
                >
                  <span className="library-book-order">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3>{book.title}</h3>
                  <p>{book.section_count} 卷章</p>
                  <span className="library-book-open">翻开阅读 →</span>
                </Link>
              ))}
            </div>
          </>
        )
      )}
    </div>
  );
}

export function LibraryBookPage() {
  const { book = "" } = useParams();
  const result = useResource<{
    book: LibraryBook;
    sections: LibrarySection[];
  }>(`/library/${book}`);
  return (
    <div className="library-home">
      <Link className="library-back" to="/library">
        ← 史料库
      </Link>
      <LoadState {...result} />
      {result.data && (
        <>
          <header className="library-hero">
            <p className="eyebrow">史书原文</p>
            <h1>{result.data.book.title}</h1>
            <p>
              {book === "shishuo-xinyu"
                ? "按三十六门阅读正文，随文展开刘孝标注。"
                : result.data.book.divisions
                  ? "按部类查找篇目。"
                  : "选择卷章，开始阅读。"}
            </p>
          </header>
          <SearchForm books={[result.data.book]} bookKey={book} />
          <LibraryContents
            book={result.data.book}
            sections={result.data.sections}
          />
        </>
      )}
    </div>
  );
}

export function LibraryReaderPage() {
  const { book = "", section = "" } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const target = params.get("paragraph") || "";
  const query = params.get("q") || "";
  const claimId = params.get("claim");
  const [tableView, setTableView] = useState(true);
  const lookup = new URLSearchParams();
  if (target) lookup.set("paragraph", target);
  else if (params.has("page")) lookup.set("page", params.get("page")!);
  const result = useResource<LibraryReading>(
    `/library/${book}/sections/${section}?${lookup}`,
  );
  const contents = useResource<{
    book: LibraryBook;
    sections: LibrarySection[];
  }>(`/library/${book}`);
  const evidence = useResource<{ items: EvidenceClaim[] }>(
    claimId && /^[a-f0-9-]{36}$/i.test(claimId)
      ? `/catalog/fact_claim?claim=${claimId}`
      : undefined,
  );
  const quote = evidence.data?.items[0]
    ? (
        evidence.data.items[0].evidence ??
        splitEvidenceNote(evidence.data.items[0].note)
      ).quote.trim()
    : "";
  useEffect(() => {
    if (result.loading || !target) return;
    const paragraph = document.getElementById("paragraph-" + target);
    paragraph?.scrollIntoView({ block: "start", inline: "nearest" });
    // Keep the table's own sticky headers on screen after scrolling to a cell.
    paragraph
      ?.closest(".library-table-block")
      ?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [result.loading, result.data, target, quote, location.key, tableView]);
  const data = result.data;
  const blocks: Array<
    | { kind: "table"; paragraphs: LibraryParagraph[] }
    | { kind: "calendar"; id: string }
    | { kind: "paragraph"; paragraph: LibraryParagraph }
  > = [];
  for (const p of data?.paragraphs || []) {
    const previous = blocks[blocks.length - 1];
    if (
      tableView &&
      p.reading_group_id &&
      data?.reading_groups?.[p.reading_group_id]
    ) {
      if (
        !blocks.some(
          (b) => b.kind === "calendar" && b.id === p.reading_group_id,
        )
      )
        blocks.push({ kind: "calendar", id: p.reading_group_id });
    } else if (tableView && p.table_row) {
      if (
        previous?.kind === "table" &&
        previous.paragraphs[0].table_row!.table_id === p.table_row.table_id
      )
        previous.paragraphs.push(p);
      else blocks.push({ kind: "table", paragraphs: [p] });
    } else blocks.push({ kind: "paragraph", paragraph: p });
  }
  const pagePath = (page: number) =>
    `/library/${book}/${section}?page=${page}${query ? "&q=" + encodeURIComponent(query) : ""}`;
  const paging = data && (
    <nav className="library-pager" aria-label="原文段落翻页">
      {data.page > 0 ? (
        <Link to={pagePath(data.page - 1)}>前 40 段</Link>
      ) : (
        <span />
      )}
      {(data.page > 0 || data.has_more) && <span>第 {data.page + 1} 页</span>}
      {data.has_more ? (
        <Link to={pagePath(data.page + 1)}>后 40 段 →</Link>
      ) : (
        <span />
      )}
    </nav>
  );
  return (
    <div className="library-reader">
      <nav className="library-breadcrumb">
        <Link to="/library">史料库</Link>
        <span>/</span>
        <Link to={`/library/${book}`}>
          {data?.book.title || contents.data?.book.title || "卷章目录"}
        </Link>
      </nav>
      <LoadState {...result} />
      {data && (
        <div className="library-reading-layout">
          <aside>
            <details className="library-contents" open>
              <summary>卷章目录</summary>
              {contents.data && (
                <LibraryContents
                  book={contents.data.book}
                  sections={contents.data.sections}
                  selected={section}
                  compact
                />
              )}
            </details>
          </aside>
          <div>
            <header className="library-reading-heading">
              <p className="eyebrow">{data.book.title}</p>
              <h1>{sectionTitle(data.section)}</h1>
              <nav className="library-volume-nav" aria-label="前后卷章">
                {data.previous ? (
                  <Link to={`/library/${book}/${data.previous.id}`}>
                    ← 上一卷章
                  </Link>
                ) : (
                  <span />
                )}
                <Link to={`/library/${book}`}>目录</Link>
                {data.next ? (
                  <Link to={`/library/${book}/${data.next.id}`}>
                    下一卷章 →
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            </header>
            {Boolean(data.section.has_issues) && (
              <p className="library-hint">
                {book === "shishuo-xinyu" ? "本篇有底本校勘提示。" : "本卷部分文字或图表可能缺失。"}
              </p>
            )}
            {paging}
            {data.paragraphs.some(
              (p) => p.table_row || p.reading_group_id || p.annotation_spans || p.entry_number,
            ) && (
              <div
                className="library-reading-tools"
                role="group"
                aria-label="原文显示方式"
              >
                <button
                  aria-pressed={tableView}
                  onClick={() => setTableView(true)}
                >
                  {data.paragraphs.some((p) => p.table_row)
                    ? "表格阅读"
                    : "排版阅读"}
                </button>
                <button
                  aria-pressed={!tableView}
                  onClick={() => setTableView(false)}
                >
                  逐段原文
                </button>
              </div>
            )}
            <article className="library-original" aria-label="史料原文">
              {blocks.map((block) => {
                if (block.kind === "calendar") {
                  const group = data.reading_groups![block.id];
                  return (
                    <section
                      key={block.id}
                      className="library-calendar-group"
                      aria-label={`${group.caption}历算条目`}
                    >
                      <p className="library-calendar-direction">
                        {group.caption}
                      </p>
                      <dl>
                        {group.paragraphs.map((p, i) => (
                          <div
                            key={p.id}
                            id={"paragraph-" + p.id}
                            className={`library-calendar-field ${target === p.id ? "is-target" : ""}`}
                          >
                            <dt>
                              {
                                [
                                  "月数",
                                  "余数第一行",
                                  "余数第二行",
                                  "岁名及纪年",
                                ][i]
                              }
                            </dt>
                            <dd>
                              <Marked
                                text={p.content}
                                query={
                                  target === p.id &&
                                  quote &&
                                  p.content.includes(quote)
                                    ? quote
                                    : query
                                }
                              />
                              <ParagraphLinks
                                book={book}
                                section={section}
                                paragraph={p.id}
                              />
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  );
                }
                if (block.kind === "table")
                  return (
                    <LibraryTable
                      key={block.paragraphs[0].id}
                      paragraphs={block.paragraphs}
                      contexts={data.table_contexts || {}}
                      headers={
                        data.table_headers?.[
                          block.paragraphs[0].table_row!.table_id
                        ] || []
                      }
                      target={target}
                      quote={quote}
                      query={query}
                      renderLinks={(p) => p.related_claim_count !== 0 && (
                        <ParagraphLinks
                          book={book}
                          section={section}
                          paragraph={p.id}
                          relatedClaimCount={p.related_claim_count}
                        />
                      )}
                    />
                  );
                const p = block.paragraph;
                return (
                  <div
                    key={p.id}
                    id={"paragraph-" + p.id}
                    className={`library-paragraph library-kind-${p.kind} ${target === p.id ? "is-target" : ""}`}
                  >
                    {p.kind === "editorial_notice" && (
                      <span className="library-notice-label">资料说明</span>
                    )}
                    {tableView && p.entry_number != null && (
                      <Link
                        className="library-entry-number"
                        to={libraryPath({ book_key: book, section_id: section, paragraph_id: p.id })}
                      >
                        第 {p.entry_number} 则{p.entry_continuation ? "（续）" : ""}
                      </Link>
                    )}
                    {p.review && (
                      <details className="text-sm mb-3 text-stone-600">
                        <summary>
                          {p.review.disposition === "deferred"
                            ? "本段有待考事项"
                            : p.review.disposition === "no_new"
                              ? "已校核 · 无新增事实"
                              : "已发布事实"}
                        </summary>
                        <p>{p.review.reason}</p>
                      </details>
                    )}
                    <AnnotatedOriginal
                      paragraph={p}
                      enabled={tableView}
                      annotationLabel={data.book.annotation_label ?? "裴注"}
                      query={
                        target === p.id && quote && p.content.includes(quote)
                          ? quote
                          : query
                      }
                    />
                    {p.related_claim_count !== 0 && (
                      <ParagraphLinks
                        book={book}
                        section={section}
                        paragraph={p.id}
                        relatedClaimCount={p.related_claim_count}
                      />
                    )}
                  </div>
                );
              })}
            </article>
            {paging}
            <nav
              className="library-volume-nav library-ending"
              aria-label="继续阅读"
            >
              {data.previous ? (
                <Link to={`/library/${book}/${data.previous.id}`}>
                  ← {sectionTitle(data.previous)}
                </Link>
              ) : (
                <span />
              )}
              {data.next ? (
                <Link to={`/library/${book}/${data.next.id}`}>
                  {sectionTitle(data.next)} →
                </Link>
              ) : (
                <span>本书已到末篇</span>
              )}
            </nav>
            <FeedbackButton
              claimId={evidence.data?.items[0]?.id}
              sourceId={evidence.data?.items[0]?.source_id || undefined}
              context={`${data.book.title} · ${sectionTitle(data.section)}`}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const paragraphPages = {
  merge: (a: PageResult<ReadingLink>, b: PageResult<ReadingLink>) => ({
    ...b,
    items: [
      ...new Map([...a.items, ...b.items].map((i) => [i.claim_id, i])).values(),
    ],
  }),
};
function ParagraphLinks({
  book,
  section,
  paragraph,
  relatedClaimCount,
}: {
  book: string;
  section: string;
  paragraph: string;
  relatedClaimCount?: number;
}) {
  const [open, setOpen] = useState(false);
  const result = useInfiniteResource<PageResult<ReadingLink>>(
    open
      ? `/library/${book}/sections/${section}/links?paragraph=${paragraph}`
      : undefined,
    paragraphPages,
  );
  return (
    <details
      className="text-sm mt-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-teal-800">
        {relatedClaimCount === undefined
          ? "本段相关史事与人物"
          : `相关人物与事件（${relatedClaimCount} 条出处）`}
      </summary>
      {open && (
        <div className="mt-3">
          <LoadState {...result} />
          {result.data?.items.map((link) => (
            <p key={link.claim_id} className="mt-2">
              <Link
                className="text-teal-800"
                to={
                  link.subject_table === "person"
                    ? `/people/${link.subject_id}#evidence`
                    : link.subject_table === "event"
                      ? `/events/${link.subject_id}#evidence`
                      : `/evidence/${link.subject_table}/${link.subject_id}#claim-${link.claim_id}`
                }
              >
                {link.label} →
              </Link>
              <span className="block text-stone-500">{link.claim_text}</span>
            </p>
          ))}
          {result.data?.items.length === 0 && (
            <p>暂无可核对关联的已发布条目。</p>
          )}
          <InfiniteScroll
            {...result}
            count={result.data?.items.length}
            label="段落关联"
          />
        </div>
      )}
    </details>
  );
}
