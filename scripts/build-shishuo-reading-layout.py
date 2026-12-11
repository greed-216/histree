#!/usr/bin/env python3
"""Build the reading layout from the selected EPUB-derived original and locators."""
import argparse
from collections import defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
BOOK = 'shishuo-xinyu'
VERSION = '8dd3ed58946d'
ENTRY_PATH = re.compile(r'body/section\[1\]/ol\[1\]/li\[(\d+)\]')


def build(source_root):
    directory = source_root / 'resources/derived/history-library' / BOOK
    index = json.loads((directory / 'index.json').read_text())
    assert index['source_version'] == VERSION
    sections = [s for s in json.loads((directory / 'sections.json').read_text()) if s['kind'] == 'chapter']
    assert len(sections) == 36
    chapters = [
        dict(section_id=s['id'], volume=None, title=s['title'], division='chapters') for s in sections
    ]
    groups = defaultdict(list)
    source_texts = {}
    with gzip.open(directory / 'paragraphs.jsonl.gz', 'rt', encoding='utf-8') as stream:
        for line in stream:
            row = json.loads(line)
            if row['section_kind'] != 'chapter' or row['kind'] != 'body':
                continue
            assert row['source_version'] == VERSION
            loc = row['locator']
            source = loc['source_file']
            if source not in source_texts:
                raw = (source_root / source).read_bytes()
                assert sha256(raw).hexdigest() == loc['source_sha256']
                source_texts[source] = raw.decode('utf-8')
            text = source_texts[source][loc['char_start']:loc['char_end']]
            digest = sha256(text.encode()).hexdigest()
            assert digest == loc['raw_excerpt_sha256'], row['id']
            path, = loc['element_paths']
            match = ENTRY_PATH.fullmatch(path)
            assert match, (row['id'], path)
            groups[row['section_id'], int(match[1])].append((row['id'], text, digest))
    assert len(groups) == 1130
    for section in sections:
        numbers = [number for key, number in groups if key == section['id']]
        assert numbers == list(range(1, len(numbers) + 1)), section['id']

    annotations, notes, cross = {}, {}, {}
    for (section_id, number), rows in groups.items():
        # EPUB marks Liu's notes with 〈〉. Scan one numbered item at a time:
        # two long items have notes split across normalized paragraphs.
        text = ''.join(r[1] for r in rows)
        depth = 0
        ranges = []
        for index, char in enumerate(text):
            if char == '〈':
                if not depth:
                    start = index
                depth += 1
            elif char == '〉':
                depth -= 1
                assert depth >= 0, rows[0][0]
                if not depth:
                    ranges.append((start, index + 1))
        assert depth == 0, rows[0][0]
        offsets = []
        cursor = 0
        for position, (pid, original, digest) in enumerate(rows):
            offsets.append((pid, cursor, cursor + len(original)))
            cursor += len(original)
            annotations[pid] = dict(
                section_id=section_id, content_sha256=digest, spans=[], note_ids=[],
                entry_number=number, entry_continuation=bool(position),
            )
        for index, (start, end) in enumerate(ranges, 1):
            note_id = f'{rows[0][0]}-note-{index}'
            notes[note_id] = dict(number=index, works=[])
            parts = []
            for pid, left, right in offsets:
                if left < end and start < right:
                    a, b = max(start, left) - left, min(end, right) - left
                    annotations[pid]['spans'].append([a, b])
                    annotations[pid]['note_ids'].append(note_id)
                    parts.append(dict(paragraph_id=pid, start=a, end=b))
            assert parts
            if len(parts) > 1:
                cross[note_id] = parts
    return dict(book_key=BOOK, source_version=VERSION, annotation_label='刘注',
                divisions=[dict(id='chapters', title='三十六门')], chapters=chapters,
                tables={}, paragraphs={}, calendar_groups={}, calendar_paragraphs={},
                annotations=annotations, notes=notes, cross_paragraph_notes=cross)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=Path, default=ROOT)
    parser.add_argument('--output', type=Path, default=ROOT / 'apps/api/src/data/shishuo-reading-layout.json')
    args = parser.parse_args()
    layout = build(args.source_root)
    def encode(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    lines = []
    for key, value in layout.items():
        if isinstance(value, dict) and value:
            members = ',\n'.join(f'    {encode(k)}: {encode(v)}' for k, v in value.items())
            lines.append(f'  {encode(key)}: {{\n{members}\n  }}')
        else:
            lines.append(f'  {encode(key)}: {encode(value)}')
    args.output.write_text('{\n'+',\n'.join(lines)+'\n}\n', encoding='utf-8')
