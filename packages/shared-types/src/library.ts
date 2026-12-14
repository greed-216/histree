export interface LibraryDivision {
  id: string;
  title: string;
  start_volume?: number;
  end_volume?: number;
}
export interface LibraryBook {
  book_key: string;
  title: string;
  source_version?: string;
  section_count?: number;
  paragraph_count?: number;
  divisions?: LibraryDivision[];
  annotation_label?: string;
}
export interface LibrarySection {
  id: string;
  title: string;
  display_title?: string;
  division?: string;
  volume: number | null;
  kind?: string;
  has_issues?: number;
}
export interface LibraryLocation {
  book_key: string;
  section_id: string;
  paragraph_id: string;
}
/** Coordinates are Unicode code points in the unchanged original paragraph. */
export interface LibraryTableRow {
  table_id: string;
  caption: string;
  columns: number;
  row_index: number;
  is_header: boolean;
  cells: Array<
    [column: number, colspan: number, rowspan: number, header: boolean]
  >;
  fragments: Array<[cell: number, start: number, end: number]>;
  note_spans?: Array<[start: number, end: number]>;
  column_labels?: string[];
  calendar_year?: number;
  calendar_note?: string;
  context_cells?: Array<{
    column: number;
    colspan: number;
    rowspan: number;
    paragraph_id: string;
    start: number;
    end: number;
  }>;
}
export interface LibraryFoldedAnnotation {
  number: number;
  works: string[];
  continuation: boolean;
  text: string;
}
export interface LibraryParagraph {
  id: string;
  kind: string;
  content: string;
  ordinal: number;
  review?: { disposition: string; reason: string } | null;
  table_row?: LibraryTableRow;
  reading_group_id?: string;
  annotation_spans?: Array<[start: number, end: number]>;
  folded_annotations?: LibraryFoldedAnnotation[];
  entry_number?: number;
  entry_continuation?: boolean;
  related_claim_count?: number;
}
/** A source-verified EPUB list; all members retain their original paragraph IDs. */
export interface LibraryReadingGroup {
  caption: string;
  paragraphs: LibraryParagraph[];
}
export interface LibraryReading {
  book: LibraryBook;
  section: LibrarySection;
  paragraphs: LibraryParagraph[];
  table_headers?: Record<string, LibraryParagraph[]>;
  table_contexts?: Record<string, LibraryParagraph>;
  reading_groups?: Record<string, LibraryReadingGroup>;
  page: number;
  has_more: boolean;
  previous: LibrarySection | null;
  next: LibrarySection | null;
}
