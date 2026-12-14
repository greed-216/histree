import { createHash } from 'node:crypto';
import type {
  LibraryDivision,
  LibraryFoldedAnnotation,
  LibraryTableRow,
} from '@histree/shared-types';
import sanguozhi from '../../data/sanguozhi-reading-layout.json';
import qing from '../../data/qing-shigao-reading-layout.json';
import shiji from '../../data/shiji-reading-layout.json';
import shishuo from '../../data/shishuo-reading-layout.json';
import mingshi from '../../data/mingshi-reading-layout.json';
import mingshiOffices from '../../data/mingshi-office-reading-layout.json';

type Paragraph = Record<string, unknown>;
type Table = {
  id: string;
  section_id: string;
  caption: string;
  columns: number;
  rows: LibraryTableRow['cells'][];
  header_paragraph_ids: string[];
  column_labels?: string[];
};
type Layout = {
  book_key: string;
  source_version: string;
  divisions: LibraryDivision[];
  annotation_label?: string;
  chapters: {
    section_id: string;
    volume: number | null;
    title: string;
    division: string;
  }[];
  tables: Record<string, Table>;
  calendar_groups: Record<
    string,
    { section_id: string; caption: string; paragraph_ids: string[] }
  >;
  calendar_paragraphs: Record<
    string,
    { group_id: string; content_sha256: string }
  >;
  annotations: Record<
    string,
    {
      section_id: string;
      content_sha256: string;
      spans: Array<[number, number]>;
      note_ids?: string[];
      entry_number?: number;
      entry_continuation?: boolean;
    }
  >;
  notes?: Record<string, { number: number; works: string[] }>;
  cross_paragraph_notes?: Record<
    string,
    Array<{ paragraph_id: string; start: number; end: number }>
  >;
  paragraphs: Record<
    string,
    {
      content_sha256: string;
      table_id: string;
      row_index: number;
      fragments: LibraryTableRow['fragments'];
      note_spans?: LibraryTableRow['note_spans'];
      context_cells?: LibraryTableRow['context_cells'];
      calendar_year?: number;
      calendar_note?: string;
    }
  >;
};
const layouts = [
  qing,
  shiji,
  sanguozhi,
  shishuo,
  {
    ...mingshi,
    tables: { ...mingshi.tables, ...mingshiOffices.tables },
    paragraphs: { ...mingshi.paragraphs, ...mingshiOffices.paragraphs },
  },
] as unknown as Layout[];

export function readingParagraphAnnotation(
  p: Paragraph,
  data: Layout | null,
  sectionId: string,
) {
  const annotation = data?.annotations[p.id as string];
  if (
    annotation?.section_id === sectionId &&
    typeof p.content === 'string' &&
    createHash('sha256').update(p.content).digest('hex') ===
      annotation.content_sha256
  )
    return annotation;
}

export function readingAnnotations(
  p: Paragraph,
  data: Layout | null,
  sectionId: string,
) {
  const spans = readingParagraphAnnotation(p, data, sectionId)?.spans;
  return spans?.length ? spans : undefined;
}

export function annotationContextIds(
  paragraphs: Paragraph[],
  layout: Layout | null,
  sectionId: string,
) {
  const onPage = new Set(paragraphs.map((p) => p.id));
  const contextIds = new Set<string>();
  for (const p of paragraphs) {
    if (
      !layout?.cross_paragraph_notes ||
      !readingAnnotations(p, layout, sectionId)
    )
      continue;
    for (const id of layout.annotations[p.id as string].note_ids || []) {
      for (const span of layout.cross_paragraph_notes[id] || []) {
        if (!onPage.has(span.paragraph_id)) contextIds.add(span.paragraph_id);
      }
    }
  }
  return [...contextIds];
}

export function foldedAnnotations(
  paragraph: Paragraph,
  layout: Layout | null,
  sectionId: string,
  originals: Map<unknown, Paragraph>,
  spans = readingAnnotations(paragraph, layout, sectionId),
): LibraryFoldedAnnotation[] | undefined {
  if (!layout?.notes || !spans) return;
  const ids = layout.annotations[paragraph.id as string].note_ids;
  if (!ids || ids.length !== spans.length) return;

  const result: LibraryFoldedAnnotation[] = [];
  for (const [index, id] of ids.entries()) {
    const note = layout.notes[id];
    if (!note) return;
    const cross = layout.cross_paragraph_notes?.[id];
    const [start, end] = spans[index];
    const parts = cross ?? [
      { paragraph_id: paragraph.id as string, start, end },
    ];
    const text: string[] = [];
    for (const part of parts) {
      const source =
        part.paragraph_id === paragraph.id
          ? paragraph
          : originals.get(part.paragraph_id);
      if (
        !source ||
        typeof source.content !== 'string' ||
        (source !== paragraph && !readingAnnotations(source, layout, sectionId))
      )
        return;
      text.push(
        Array.from(source.content).slice(part.start, part.end).join('').trim(),
      );
    }
    const full = text.join('\n').trim();
    if (!full) return;
    result.push({
      ...note,
      continuation: parts[0].paragraph_id !== paragraph.id,
      text: full.replace(/^〈/, '').replace(/〉$/, ''),
    });
  }
  return result;
}

export function verifiedReadingGroups(
  data: Layout | null,
  ids: string[],
  rows: Paragraph[],
  sectionId: string,
) {
  const result: Record<string, { caption: string; paragraphs: Paragraph[] }> =
    {};
  for (const id of ids) {
    const group = data?.calendar_groups[id];
    if (!group || group.section_id !== sectionId) continue;
    const members = group.paragraph_ids.map((pid) =>
      rows.find((p) => p.id === pid),
    );
    if (
      members.some(
        (p, i) =>
          !p ||
          typeof p.content !== 'string' ||
          p.kind !== 'body' ||
          createHash('sha256').update(p.content).digest('hex') !==
            data!.calendar_paragraphs[group.paragraph_ids[i]].content_sha256,
      )
    )
      continue;
    result[id] = { caption: group.caption, paragraphs: members as Paragraph[] };
  }
  return result;
}

export function readingLayout(book: string, version: string): Layout | null {
  return (
    layouts.find(
      (layout) => book === layout.book_key && version === layout.source_version,
    ) ?? null
  );
}

export function readingSection<T extends Record<string, unknown>>(
  section: T,
  data: Layout | null,
) {
  const chapter = data?.chapters.find(
    (c) => c.section_id === section.id && c.volume === section.volume,
  );
  return chapter
    ? { ...section, display_title: chapter.title, division: chapter.division }
    : section;
}

export function readingRow(
  paragraph: Paragraph,
  data: Layout | null,
  sectionId?: string,
): LibraryTableRow | undefined {
  if (typeof paragraph.id !== 'string' || typeof paragraph.content !== 'string')
    return;
  const row = data?.paragraphs[paragraph.id];
  if (
    !row ||
    paragraph.kind !== 'table_row' ||
    createHash('sha256').update(paragraph.content).digest('hex') !==
      row.content_sha256
  )
    return;
  const table = data!.tables[row.table_id];
  if (sectionId && table.section_id !== sectionId) return;
  const cells = table.rows[row.row_index];
  return {
    table_id: table.id,
    caption: table.caption,
    columns: table.columns,
    row_index: row.row_index,
    cells,
    fragments: row.fragments,
    ...(row.note_spans ? { note_spans: row.note_spans } : {}),
    is_header: table.header_paragraph_ids.includes(paragraph.id),
    ...(table.column_labels ? { column_labels: table.column_labels } : {}),
    ...(row.context_cells ? { context_cells: row.context_cells } : {}),
    ...(row.calendar_year ? { calendar_year: row.calendar_year } : {}),
    ...(row.calendar_note ? { calendar_note: row.calendar_note } : {}),
  };
}

/** Context is also live original text; missing or edited owners disable carry-over. */
export function verifiedTableContexts(
  data: Layout | null,
  ids: string[],
  rows: Paragraph[],
  sectionId: string,
) {
  const result: Record<string, Paragraph & { table_row: LibraryTableRow }> = {};
  for (const id of ids) {
    const p = rows.find((row) => row.id === id);
    const row = p && readingRow(p, data, sectionId);
    if (p && row) result[id] = { ...p, table_row: row };
  }
  return result;
}

/** A changed or missing original header disables layout for its whole table. */
export function verifiedHeaders(
  data: Layout,
  tableIds: string[],
  headers: Paragraph[],
) {
  const result: Record<
    string,
    Array<Paragraph & { table_row: LibraryTableRow }>
  > = {};
  for (const id of tableIds) {
    const table = data.tables[id];
    const rows = table.header_paragraph_ids.map((pid) =>
      headers.find((p) => p.id === pid),
    );
    if (rows.some((p) => !p || !readingRow(p, data))) continue;
    result[id] = rows.map((p) => ({ ...p!, table_row: readingRow(p!, data)! }));
  }
  return result;
}
