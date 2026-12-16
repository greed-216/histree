import { createHash } from 'node:crypto';
import {
  readingLayout,
  readingRow,
  readingSection,
  readingParagraphAnnotation,
  annotationContextIds,
  foldedAnnotations,
  verifiedHeaders,
  verifiedTableContexts,
} from './reading-layout';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

describe('Reading layout is independent of immutable text and evidence', () => {
  const data = readingLayout('shiji', '174f8dfa444c')!;
  const header = {
    id: 'shiji-174f8dfa444c-p002487',
    kind: 'table_row',
    content: '元前 \t紀年 \t大事紀。 \t相位。 \t將位。 \t御史大夫位。',
  };
  it('only decorates the bound book edition and section-volume pair', () => {
    expect(readingLayout('hanshu', '174f8dfa444c')).toBeNull();
    expect(readingLayout('shiji', 'new-edition')).toBeNull();
    expect(
      readingSection(
        { id: 'shiji-174f8dfa444c-s0014', volume: 13, title: '卷十三' },
        data,
      ),
    ).toMatchObject({
      title: '卷十三',
      display_title: '三代世表',
      division: 'biao',
    });
    expect(
      readingSection({ id: 'shiji-174f8dfa444c-s0014', volume: 14 }, data),
    ).not.toHaveProperty('display_title');
  });
  it('requires exact original bytes, kind and stable paragraph ID', () => {
    expect(hash(header.content)).toBe(
      data.paragraphs[header.id].content_sha256,
    );
    expect(readingRow(header, data)).toMatchObject({
      columns: 6,
      is_header: true,
    });
    expect(
      readingRow(
        { ...header, content: header.content.replace('相位', '將位') },
        data,
      ),
    ).toBeUndefined();
    expect(
      readingRow(
        { ...header, content: header.content.replaceAll('\t', ' ') },
        data,
      ),
    ).toBeUndefined();
    expect(readingRow({ ...header, kind: 'body' }, data)).toBeUndefined();
    expect(readingRow({ ...header, id: 'other' }, data)).toBeUndefined();
    expect(readingRow(header, data, 'other-section')).toBeUndefined();
  });
  it('never displays cached headers when the live original is missing or changed', () => {
    const id = data.paragraphs[header.id].table_id;
    expect(verifiedHeaders(data, [id], [header])[id]).toHaveLength(1);
    expect(verifiedHeaders(data, [id], [])).toEqual({});
    expect(
      verifiedHeaders(data, [id], [{ ...header, content: 'changed' }]),
    ).toEqual({});
  });
  it('keeps multi-paragraph physical rows and explicit merged columns', () => {
    const a = data.paragraphs['shiji-174f8dfa444c-p001413'];
    const b = data.paragraphs['shiji-174f8dfa444c-p001422'];
    expect([a.table_id, a.row_index]).toEqual([b.table_id, b.row_index]);
    expect(b.fragments[0][0]).toBe(15);
    expect(
      Object.values(data.tables).some((t) =>
        t.rows.some((row) => row.some((cell) => cell[1] > 1)),
      ),
    ).toBe(true);
  });
  it('binds Ming year carry-over to live original text and the correct section', () => {
    const ming = readingLayout('mingshi', '2f603db3d81e')!;
    const id = 'mingshi-2f603db3d81e-p018057';
    const source = {
      id,
      kind: 'table_row',
      content:
        '太祖洪武元年戊申\t中書令 時中書及都督府議倣元制，設中書令，太子為之。太祖曰：「吾子年未長，學未充，更事未多。所宜尊禮師傅，講習經傳，博通古今，識達機宜。他日軍國重務，皆令啟聞，何必作中書令乎？」遂不設。',
    };
    expect(readingRow(source, ming)?.calendar_year).toBe(1368);
    expect(
      verifiedTableContexts(ming, [id], [source], 'mingshi-2f603db3d81e-s0110')[
        id
      ],
    ).toBeDefined();
    expect(
      verifiedTableContexts(
        ming,
        [id],
        [{ ...source, content: 'changed' }],
        'mingshi-2f603db3d81e-s0110',
      ),
    ).toEqual({});
    expect(verifiedTableContexts(ming, [id], [source], 'other')).toEqual({});
    expect(readingLayout('mingshi', 'different')).toBeNull();
  });
  it('preserves seven-office positions after missing EPUB empty cells', () => {
    const ming = readingLayout('mingshi', '2f603db3d81e')!;
    const source = {
      id: 'mingshi-2f603db3d81e-p019148',
      kind: 'table_row',
      content:
        '李冕七月，侍郎試。十月為江西布政司試參政。\t趙本去年十一月任，以後無考。\t呂宗藝去年十一月任，以後無考。\t薛祥二月任。\t安然正月任，五月致仕。',
    };
    const row = readingRow(source, ming, 'mingshi-2f603db3d81e-s0112');
    expect(row).toMatchObject({ columns: 8, calendar_year: 1380 });
    expect(
      ming.tables[ming.paragraphs[source.id].table_id].rows[
        ming.paragraphs[source.id].row_index
      ].map((cell) => cell[0]),
    ).toEqual([3, 4, 5, 6, 7]);
    expect(
      readingRow(
        { ...source, content: source.content.replace('趙本', '趙某') },
        ming,
      ),
    ).toBeUndefined();
    expect(
      readingRow(source, ming, 'mingshi-2f603db3d81e-s0113'),
    ).toBeUndefined();
  });
});

describe('Sanguozhi folded annotations', () => {
  it('loads all chapter divisions for the reviewed edition', () => {
    const data = readingLayout('sanguozhi', '631314e0fecb');
    expect(data?.divisions.map((division) => division.title)).toEqual([
      '魏书',
      '蜀书',
      '吴书',
    ]);
    expect(data?.chapters).toHaveLength(65);
    expect(readingLayout('sanguozhi', 'other-edition')).toBeNull();
  });

  it('joins a note across pages only when both originals match', () => {
    const opening = { id: 'opening', content: '正文〈𠮷字' };
    const ending = { id: 'ending', content: '續文〉正文' };
    const layout = {
      ...readingLayout('sanguozhi', '631314e0fecb')!,
      annotations: {
        opening: {
          section_id: 'section',
          content_sha256: hash(opening.content),
          spans: [[2, 5] as [number, number]],
          note_ids: ['note'],
        },
        ending: {
          section_id: 'section',
          content_sha256: hash(ending.content),
          spans: [[0, 3] as [number, number]],
          note_ids: ['note'],
        },
      },
      notes: { note: { number: 1, works: ['魏书'] } },
      cross_paragraph_notes: {
        note: [
          { paragraph_id: 'opening', start: 2, end: 5 },
          { paragraph_id: 'ending', start: 0, end: 3 },
        ],
      },
    };
    expect(annotationContextIds([ending], layout, 'section')).toEqual([
      'opening',
    ]);
    const originals = new Map<unknown, Record<string, unknown>>([
      ['opening', opening],
    ]);
    expect(foldedAnnotations(ending, layout, 'section', originals)).toEqual([
      { number: 1, works: ['魏书'], continuation: true, text: '𠮷字\n續文' },
    ]);
    originals.set('opening', { ...opening, content: 'changed' });
    expect(
      foldedAnnotations(ending, layout, 'section', originals),
    ).toBeUndefined();
  });
});

describe('Shishuo Xinyu numbered entries and Liu annotations', () => {
  const section = 'shishuo-xinyu-8dd3ed58946d-s0003';

  it('uses the edition’s 36 categories without assigning fictitious volume numbers', () => {
    const layout = readingLayout('shishuo-xinyu', '8dd3ed58946d')!;
    expect(layout.annotation_label).toBe('刘注');
    expect(layout.chapters).toHaveLength(36);
    expect(readingSection({ id: section, volume: null }, layout)).toMatchObject(
      {
        display_title: '德行第一',
        division: 'chapters',
      },
    );
    expect(readingLayout('shishuo-xinyu', 'different-edition')).toBeNull();
  });

  it('keeps split entries under the same number and rejects changed source bytes', () => {
    const layout = readingLayout('shishuo-xinyu', '8dd3ed58946d')!;
    const first = 'shishuo-xinyu-8dd3ed58946d-p000076';
    const continued = 'shishuo-xinyu-8dd3ed58946d-p000077';
    expect(layout.annotations[first]).toMatchObject({
      entry_number: 9,
      entry_continuation: false,
    });
    expect(layout.annotations[continued]).toMatchObject({
      entry_number: 9,
      entry_continuation: true,
    });
    expect(
      Object.values(layout.cross_paragraph_notes!).some(
        (parts) =>
          parts.map((p) => p.paragraph_id).join(',') ===
          [first, continued].join(','),
      ),
    ).toBe(true);
    expect(
      readingParagraphAnnotation(
        {
          id: 'shishuo-xinyu-8dd3ed58946d-p000020',
          content: '原文已改动',
        },
        layout,
        section,
      ),
    ).toBeUndefined();
  });
});

describe('Qing grand secretaries', () => {
  const layout = readingLayout('qing-shigao', '99ab36d27b5e')!;
  const key = 'qing-shigao-99ab36d27b5e-';
  const section = key + 's0175';
  const source = {
    id: key + 'p015618',
    kind: 'table_row',
    content: '崇德二年丁丑 \t剛林 范文程 希福 鮑承先',
  };
  it('keeps the same section IDs and restores the empty assistant column', () => {
    expect(layout.chapters).toHaveLength(531);
    expect(readingSection({id:section,volume:174},layout)).toMatchObject({
      division: 'biao', display_title: '表十四 · 大學士年表一',
    });
    const row = readingRow(source, layout, section)!;
    expect(row.calendar_year).toBe(1637);
    expect(row.cells).toHaveLength(3);
    expect(row.fragments.map(f => f[0])).toEqual([0,1,1,1,1]);
    expect(readingRow({...source,content:source.content+' '},layout)).toBeUndefined();
    expect(readingRow(source,layout,key+'s0176')).toBeUndefined();
    expect(readingLayout('qing-shigao','other')).toBeNull();
    expect(verifiedHeaders(layout,[row.table_id],[])).toEqual({});
  });

  it('binds lineage notes to the matching source without substituting its characters', () => {
    const p = {id:key+'p013582', kind:'table_row', content:'褚晏'};
    const row = readingRow(p,layout,key+'s0162')!;
    expect(row.calendar_note).toContain('褚宴');
    expect(p.content).toBe('褚晏');
    expect(readingRow({...p,content:'褚宴'},layout,key+'s0162')).toBeUndefined();
    expect(layout.paragraphs[key+'p014078'].calendar_note).toContain('乾隆四十九年');
    expect(layout.paragraphs[key+'p014220'].calendar_note).toContain('康熙十五年');
    expect(layout.paragraphs[key+'p014236'].calendar_note).toContain('繼峯');
    expect(layout.paragraphs[key+'p013574'].calendar_note).toBeUndefined();
  });

  it('keeps the full parent name in the note beside 玉廣', () => {
    const row = layout.paragraphs[key+'p014377'];
    expect(row.note_spans).toEqual([[3, 29], [33, 57]]);
    expect(row.fragments[1]).toEqual([8, 31, 57]);
    expect(layout.paragraphs[key+'p014277'].calendar_note).toContain('1615');
    expect(layout.paragraphs[key+'p014336'].calendar_note).toContain('顺治二年');
    expect(layout.paragraphs[key+'p014364'].calendar_note).toContain('旭昇');
  });

  it('keeps the competing titles, names and dates on their own lineage rows', () => {
    expect(layout.paragraphs[key+'p014394'].calendar_note).toContain('四十四年四月');
    expect(layout.paragraphs[key+'p014405'].calendar_note).toContain('奉恩将军');
    expect(layout.paragraphs[key+'p014410'].calendar_note).toContain('庆宁');
    expect(layout.paragraphs[key+'p014422'].calendar_note).toContain('数字 0');
    expect(layout.paragraphs[key+'p014452'].calendar_note).toContain('充保');
    expect(layout.paragraphs[key+'p014454'].calendar_note).toContain('嘉庆只有二十五年');
  });

  it('documents the title succession and personal names in the Li and Kang branches', () => {
    expect(layout.paragraphs[key+'p014456'].calendar_note).toContain('苏芳之子');
    expect(layout.paragraphs[key+'p014463'].calendar_note).toContain('顺治元年');
    expect(layout.paragraphs[key+'p014468'].calendar_note).toContain('四十三年');
    expect(layout.paragraphs[key+'p014487'].calendar_note).toContain('兄弟');
    expect(layout.paragraphs[key+'p014492'].calendar_note).toContain('康亲正');
    expect(layout.paragraphs[key+'p014493'].calendar_note).toContain('二十年十二月');
  });

  it('explains ambiguous names and separate succession dates for the sons of Taizu', () => {
    expect(layout.paragraphs[key+'p014497'].calendar_note).toContain('人名');
    expect(layout.paragraphs[key+'p014513'].calendar_note).toContain('出嗣');
    expect(layout.paragraphs[key+'p014524'].calendar_note).toContain('镇国将军');
    expect(layout.paragraphs[key+'p014534'].calendar_note).toContain('班布尔善');
    expect(layout.paragraphs[key+'p014545'].calendar_note).toContain('十年追谥');
    expect(layout.paragraphs[key+'p014547'].calendar_note).toContain('五年九月');
    expect(layout.paragraphs[key+'p014551'].calendar_note).toContain('文昭');
  });

  it('keeps 布蘭泰 in the note for 恆明 and distinguishes the year of the ruling', () => {
    const row = layout.paragraphs[key+'p014557'];
    expect(row.fragments[6]).toEqual([7, 220, 246]);
    expect(row.note_spans[6]).toEqual([222, 246]);
    expect(layout.paragraphs[key+'p014413'].calendar_note).toContain('三十九年十二月追降');
    expect(layout.paragraphs[key+'p014555'].calendar_note).toContain('五月再次');
    expect(layout.paragraphs[key+'p014556'].calendar_note).toContain('十二年四月');
    expect(layout.paragraphs[key+'p014567'].calendar_note).toContain('岳希');
  });

  it('anchors variant readings to the relevant family and office', () => {
    expect(layout.paragraphs[key+'p014569'].calendar_note).toContain('噶布喇');
    expect(layout.paragraphs[key+'p014580'].calendar_note).toContain('黑龙江将军');
    expect(layout.paragraphs[key+'p014593'].calendar_note).toContain('伯尔逊');
    expect(layout.paragraphs[key+'p014601'].calendar_note).toContain('劳亲');
    expect(layout.paragraphs[key+'p014603'].calendar_note).toContain('过继');
    expect(layout.paragraphs[key+'p014605'].calendar_note).toContain('二等辅国将军');
    expect(layout.paragraphs[key+'p014617'].calendar_note).toContain('八年加');
    expect(layout.paragraphs[key+'p014622'].calendar_note).toContain('生父是盛照');
    expect(layout.paragraphs[key+'p014632'].calendar_note).toContain('积善阿');
    expect(layout.paragraphs[key+'p014642'].calendar_note).toContain('普奇首次革爵');
  });

  it('keeps 對清額 in the note for 福格 and distinguishes biological and adoptive fathers', () => {
    const row = layout.paragraphs[key+'p014752'];
    expect(row.fragments).toEqual([[2, 0, 32]]);
    expect(row.note_spans).toEqual([[2, 32]]);
    expect(row.calendar_note).toContain('对清额的第八子');
    expect(layout.paragraphs[key+'p014649'].calendar_note).toContain('崇德二年');
    expect(layout.paragraphs[key+'p014674'].calendar_note).toContain('盛昱');
    expect(layout.paragraphs[key+'p014700'].calendar_note).toContain('胤禄');
    expect(layout.paragraphs[key+'p014727'].calendar_note).toContain('嗣父是祥端');
    expect(layout.paragraphs[key+'p014734'].calendar_note).toContain('九月改袭');
    expect(layout.paragraphs[key+'p014740'].calendar_note).toContain('常寧');
    expect(layout.paragraphs[key+'p014747'].calendar_note).toContain('排行');
  });

  it('shows the conflicting dates, ranks and family links beside the correct households', () => {
    expect(layout.paragraphs[key+'p014764'].calendar_note).toContain('八年五月');
    expect(layout.paragraphs[key+'p014784'].calendar_note).toContain('载龄');
    expect(layout.paragraphs[key+'p014790'].calendar_note).toContain('五十三年');
    expect(layout.paragraphs[key+'p014796'].calendar_note).toContain('三十七年三月');
    expect(layout.paragraphs[key+'p014802'].calendar_note).toContain('奕楓第三子');
    expect(layout.paragraphs[key+'p014809'].calendar_note).toContain('塞思黑');
    expect(layout.paragraphs[key+'p014814'].calendar_note).toContain('嗣父是弘暾');
  });

  it('keeps the later Shengzu notes with the named branch and its original row', () => {
    expect(layout.paragraphs[key+'p014831'].calendar_note).toContain('宣统帝');
    expect(layout.paragraphs[key+'p014835'].calendar_note).toContain('同治三年晋一等');
    expect(layout.paragraphs[key+'p014870'].calendar_note).toContain('嗣父是永瑺');
    expect(layout.paragraphs[key+'p014877'].calendar_note).toContain('道光十八年');
    expect(layout.paragraphs[key+'p014898'].calendar_note).toContain('嗣孙');
    expect(layout.paragraphs[key+'p014901'].calendar_note).toContain('嘉庆十五年');
    expect(layout.paragraphs[key+'p014914'].calendar_note).toContain('諴');
    expect(layout.paragraphs[key+'p014925'].calendar_note).toContain('承瑞');
    expect(layout.paragraphs[key+'p014933'].calendar_note).toContain('允䄔');
  });

  it('explains succession, conflicting ranks and courtesy titles on their own rows', () => {
    expect(layout.paragraphs[key+'p014812'].calendar_note).toContain('嗣孙');
    expect(layout.paragraphs[key+'p014895'].calendar_note).toContain('嗣孙');
    expect(layout.paragraphs[key+'p014942'].calendar_note).toContain('三十五年');
    expect(layout.paragraphs[key+'p014956'].calendar_note).toContain('二等辅国将军');
    expect(layout.paragraphs[key+'p014967'].calendar_note).toContain('皇八子');
    expect(layout.paragraphs[key+'p014970'].calendar_note).toContain('三十七年九月');
    expect(layout.paragraphs[key+'p014978'].calendar_note).toContain('永瑆');
    expect(layout.paragraphs[key+'p014984'].calendar_note).toContain('奕绮');
    expect(layout.paragraphs[key+'p014987'].calendar_note).toContain('荣郡王');
    expect(layout.paragraphs[key+'p014996'].calendar_note).toContain('仍是贝勒');
    expect(layout.paragraphs[key+'p014999'].calendar_note).toContain('庆亲王');
  });

  it('distinguishes adoptive lines, posthumous ranks and dates through the last prince table', () => {
    expect(layout.paragraphs[key+'p015000'].calendar_note).toContain('载锐');
    expect(layout.paragraphs[key+'p015020'].calendar_note).toContain('永璂');
    expect(layout.paragraphs[key+'p015025'].calendar_note).toContain('绵性');
    expect(layout.paragraphs[key+'p015030'].calendar_note).toContain('嘉庆二十五年');
    expect(layout.paragraphs[key+'p015031'].calendar_note).toContain('道光三十年');
    expect(layout.paragraphs[key+'p015036'].calendar_note).toContain('载中');
    expect(layout.paragraphs[key+'p015041'].calendar_note).toContain('十五年');
    expect(layout.paragraphs[key+'p015045'].calendar_note).toContain('载滢');
    expect(layout.paragraphs[key+'p015050'].calendar_note).toContain('癸酉');
    expect(layout.paragraphs[key+'p015051'].calendar_note).toContain('奕谟');
    expect(layout.paragraphs[key+'p015052'].calendar_note).toContain('嗣孙');
    expect(layout.paragraphs[key+'p015055'].calendar_note).toContain('追封年');
  });

  it('preserves the eight princess columns without shifting missing names or dates', () => {
    const table = layout.tables['qing-shigao-v166'];
    expect(table.column_labels).toEqual(['屬','母','名','封','下嫁','生薨','額駙事略','附載']);
    expect(table.rows).toHaveLength(96);
    expect(table.header_paragraph_ids).toEqual([key+'p015058']);
    expect(layout.paragraphs[key+'p015059'].fragments.map(f => f[0])).toEqual([0,1,4,6,7]);
    expect(layout.paragraphs[key+'p015060'].fragments.map(f => f[0])).toEqual([0,1,2,3,4,5,6]);
    expect(layout.paragraphs[key+'p015062'].calendar_note).toContain('卷209');
    expect(layout.paragraphs[key+'p015153'].row_index).toBe(95);
  });

  it('keeps alternate names and regnal dates beside the correct princess', () => {
    expect(layout.paragraphs[key+'p015066'].calendar_note).toContain('鄂托伊');
    expect(layout.paragraphs[key+'p015068'].calendar_note).toContain('图尔格');
    expect(layout.paragraphs[key+'p015069'].calendar_note).toContain('顺治十三年');
    expect(layout.paragraphs[key+'p015070'].calendar_note).toContain('阿布鼐');
    expect(layout.paragraphs[key+'p015071'].calendar_note).toContain('姑母');
    expect(layout.paragraphs[key+'p015073'].calendar_note).toContain('康熙六年');
    expect(layout.paragraphs[key+'p015075'].calendar_note).toContain('喇瑪思');
    expect(layout.paragraphs[key+'p015078'].calendar_note).toContain('圖賴');
    expect(layout.paragraphs[key+'p015080'].calendar_note).toContain('兵部右侍郎');
    expect(layout.paragraphs[key+'p015081'].calendar_note).toContain('同母姐妹');
  });

  it('pairs family names and disputed dates with the relevant princesses', () => {
    expect(layout.paragraphs[key+'p015082'].calendar_note).toContain('吴应熊');
    expect(layout.paragraphs[key+'p015084'].calendar_note).toContain('缺年数');
    expect(layout.paragraphs[key+'p015086'].calendar_note).toContain('讷尔杜');
    expect(layout.paragraphs[key+'p015089'].calendar_note).toContain('母氏不同');
    expect(layout.paragraphs[key+'p015092'].calendar_note).toContain('达尔汉亲王');
    expect(layout.paragraphs[key+'p015093'].calendar_note).toContain('1673年');
    expect(layout.paragraphs[key+'p015096'].calendar_note).toContain('纳木达克');
    expect(layout.paragraphs[key+'p015099'].calendar_note).toContain('乾隆八年');
    expect(layout.paragraphs[key+'p015101'].calendar_note).toContain('闰八月');
    expect(layout.paragraphs[key+'p015103'].calendar_note).toContain('策凌');
  });

  it('keeps alternate years and adoptive parents beside the relevant princesses', () => {
    expect(layout.paragraphs[key+'p015098'].calendar_note).toContain('三十一年十月己亥');
    expect(layout.paragraphs[key+'p015105'].calendar_note).toContain('闰四月');
    expect(layout.paragraphs[key+'p015106'].calendar_note).toContain('苍津');
    expect(layout.paragraphs[key+'p015107'].calendar_note).toContain('孙承迈');
    expect(layout.paragraphs[key+'p015114'].calendar_note).toContain('常宁');
    expect(layout.paragraphs[key+'p015117'].calendar_note).toContain('未進月');
    expect(layout.paragraphs[key+'p015119'].calendar_note).toContain('胤礽');
    expect(layout.paragraphs[key+'p015120'].calendar_note).toContain('允祥');
    expect(layout.paragraphs[key+'p015121'].calendar_note).toContain('允禄');
  });

  it('distinguishes princesses who shared dates, names or titles under Qianlong and Jiaqing', () => {
    expect(layout.paragraphs[key+'p015124'].calendar_note).toContain('双俸');
    expect(layout.paragraphs[key+'p015125'].calendar_note).toContain('三月下嫁');
    expect(layout.paragraphs[key+'p015128'].calendar_note).toContain('超勇亲王');
    expect(layout.paragraphs[key+'p015131'].calendar_note).toContain('两次');
    expect(layout.paragraphs[key+'p015132'].calendar_note).toContain('养父');
    expect(layout.paragraphs[key+'p015133'].calendar_note).toContain('四月三十日');
    expect(layout.paragraphs[key+'p015135'].calendar_note).toContain('弟弟的儿子');
    expect(layout.paragraphs[key+'p015136'].calendar_note).toContain('庄敬');
    expect(layout.paragraphs[key+'p015137'].calendar_note).toContain('卷340');
    expect(layout.paragraphs[key+'p015141'].calendar_note).toContain('卷306');
  });

  it('distinguishes final princess rows by chronology, succession and who died', () => {
    expect(layout.paragraphs[key+'p015142'].calendar_note).toContain('追封郡主');
    expect(layout.paragraphs[key+'p015145'].calendar_note).toContain('追赐亲王衔');
    expect(layout.paragraphs[key+'p015146'].calendar_note).toContain('十二月初三');
    expect(layout.paragraphs[key+'p015147'].calendar_note).toContain('虚岁三十');
    expect(layout.paragraphs[key+'p015148'].calendar_note).toContain('只记两女');
    expect(layout.paragraphs[key+'p015149'].calendar_note).toContain('服饰');
    expect(layout.paragraphs[key+'p015150'].calendar_note).toContain('德崇');
    expect(layout.paragraphs[key+'p015151'].calendar_note).toContain('次年正月');
    expect(layout.paragraphs[key+'p015152'].calendar_note).toContain('符珍');
    expect(layout.paragraphs[key+'p015153'].calendar_note).toContain('指志端');
  });

  it('carries only the occupied generations into a new in-law branch', () => {
    const table = layout.tables['qing-shigao-v167'];
    expect(table.column_labels).toHaveLength(12);
    expect(table.column_labels?.[11]).toBe('十二世');
    const branch = layout.paragraphs[key+'p015168'];
    const cells = table.rows[branch.row_index];
    expect(branch.context_cells?.map(c => c.column)).toEqual([0, 1, 2, 3, 4]);
    expect(branch.context_cells?.every(c => c.paragraph_id === key+'p015167')).toBe(true);
    expect(cells[branch.fragments[0][0]][0]).toBe(5);
  });

  it('distinguishes the combined first grant header from the empty frontier heading', () => {
    for (const [v, n] of [[168, 43], [169, 26], [170, 36], [171, 103], [172, 100],
      [173, 86], [209, 93], [210, 104], [211, 99]]) {
      const table = layout.tables['qing-shigao-v'+v];
      expect(table.rows.length).toBe(n);
      expect(table.columns).toBe(v < 209 ? 20 : 18);
      expect(table.column_labels?.slice(0, 3)).toEqual([
        v < 209 ? '爵号' : '部属与爵号', '初封', '第 1 次承袭',
      ]);
      expect(table.rows[0][0][1]).toBe(v < 209 ? 2 : 1);
      expect(layout.paragraphs[table.header_paragraph_ids[0]].fragments[0][0]).toBe(v < 209 ? 0 : 1);
    }
    const row = layout.paragraphs[key+'p015255'];
    expect(row.context_cells).toEqual([expect.objectContaining({
      paragraph_id: key+'p015254', column: 0, rowspan: 2,
    })]);
    expect(layout.tables[row.table_id].rows[row.row_index][row.fragments[0][0]][0]).toBe(1);
  });

  it('checks the first ten consort family notes against lineage and reigns', () => {
    expect(layout.paragraphs[key+'p015165'].calendar_note).toContain('杨吉砮');
    expect(layout.paragraphs[key+'p015166'].calendar_note).toContain('七月庚寅');
    expect(layout.paragraphs[key+'p015167'].calendar_note).toContain('巴图鲁称号');
    expect(layout.paragraphs[key+'p015168'].calendar_note).toContain('从第六世');
    expect(layout.paragraphs[key+'p015169'].calendar_note).toContain('道光三年');
    expect(layout.paragraphs[key+'p015170'].calendar_note).toContain('第九世');
    expect(layout.paragraphs[key+'p015171'].calendar_note).toContain('康熙十六年');
    expect(layout.paragraphs[key+'p015172'].calendar_note).toContain('雍正三年二月');
    expect(layout.paragraphs[key+'p015173'].calendar_note).toContain('乾隆四十三年');
    expect(layout.paragraphs[key+'p015174'].calendar_note).toContain('前八世');
  });

  it('checks consort titles and disputed dates without changing the transcription', () => {
    expect(layout.paragraphs[key+'p015175'].calendar_note).toContain('襄壮');
    expect(layout.paragraphs[key+'p015176'].calendar_note).toContain('图巴');
    expect(layout.paragraphs[key+'p015177'].calendar_note).toContain('噶布喇');
    expect(layout.paragraphs[key+'p015178'].calendar_note).toContain('弟弟的儿子');
    expect(layout.paragraphs[key+'p015179'].calendar_note).toContain('叔父');
    expect(layout.paragraphs[key+'p015180'].calendar_note).toContain('禄丰');
    expect(layout.paragraphs[key+'p015181'].calendar_note).toContain('二十七年');
    expect(layout.paragraphs[key+'p015182'].calendar_note).toContain('第十六子');
    expect(layout.paragraphs[key+'p015183'].calendar_note).toContain('追赠太傅');
    expect(layout.paragraphs[key+'p015184'].calendar_note).toContain('停袭');
    expect(layout.paragraphs[key+'p015185'].calendar_note).toContain('咸丰五年');
    expect(layout.paragraphs[key+'p015186'].calendar_note).toContain('正黄旗');
    expect(layout.paragraphs[key+'p015187'].calendar_note).toContain('下未');
  });

  it('checks the last eighteen consort notes on titles and succession', () => {
    expect(layout.paragraphs[key+'p015188'].calendar_note).toContain('在任');
    expect(layout.paragraphs[key+'p015189'].calendar_note).toContain('侄子');
    expect(layout.paragraphs[key+'p015190'].calendar_note).toContain('庄悫');
    expect(layout.paragraphs[key+'p015191'].calendar_note).toContain('哥哥');
    expect(layout.paragraphs[key+'p015192'].calendar_note).toContain('傅玉');
    expect(layout.paragraphs[key+'p015193'].calendar_note).toContain('曾孙');
    expect(layout.paragraphs[key+'p015194'].calendar_note).toContain('仍保留');
    expect(layout.paragraphs[key+'p015195'].calendar_note).toContain('辛巳');
    expect(layout.paragraphs[key+'p015196'].calendar_note).toContain('勤悫');
    expect(layout.paragraphs[key+'p015197'].calendar_note).toContain('锡敏');
    expect(layout.paragraphs[key+'p015198'].calendar_note).toContain('书明阿');
    expect(layout.paragraphs[key+'p015199'].calendar_note).toContain('孙子');
    expect(layout.paragraphs[key+'p015200'].calendar_note).toContain('弟弟');
    expect(layout.paragraphs[key+'p015201'].calendar_note).toContain('朴玉');
    expect(layout.paragraphs[key+'p015202'].calendar_note).toContain('恩焘');
    expect(layout.paragraphs[key+'p015203'].calendar_note).toContain('辛未');
    expect(layout.paragraphs[key+'p015204'].calendar_note).toContain('嗣孙');
    expect(layout.paragraphs[key+'p015205'].calendar_note).toContain('隆裕');
  });

  it('checks the first seven rows of official titles against the annals and biographies', () => {
    expect(layout.paragraphs[key+'p015209'].calendar_note).toContain('廷训');
    expect(layout.paragraphs[key+'p015210'].calendar_note).toContain('怀顺王');
    expect(layout.paragraphs[key+'p015211'].calendar_note).toContain('长子');
    expect(layout.paragraphs[key+'p015212'].calendar_note).toContain('壬戌');
    expect(layout.paragraphs[key+'p015213'].calendar_note).toContain('清端');
    expect(layout.paragraphs[key+'p015214'].calendar_note).toContain('闰四月');
    expect(layout.paragraphs[key+'p015215'].calendar_note).toContain('博端');
  });

  it('checks ranks and succession in the six ducal families from Yanguli to Huang Wu', () => {
    expect(layout.paragraphs[key+'p015216'].calendar_note).toContain('塔瞻');
    expect(layout.paragraphs[key+'p015217'].calendar_note).toContain('辉塞');
    expect(layout.paragraphs[key+'p015218'].calendar_note).toContain('庆玉');
    expect(layout.paragraphs[key+'p015219'].calendar_note).toContain('心裕');
    expect(layout.paragraphs[key+'p015220'].calendar_note).toContain('博尔屯');
    expect(layout.paragraphs[key+'p015221'].calendar_note).toContain('黄懋澄');
  });

  it('checks the dates and heirs of the eight ducal lines from Tuhai to Mingrui', () => {
    expect(layout.paragraphs[key+'p015222'].calendar_note).toContain('玛尔赛');
    expect(layout.paragraphs[key+'p015223'].calendar_note).toContain('一等侯');
    expect(layout.paragraphs[key+'p015224'].calendar_note).toContain('二年三月');
    expect(layout.paragraphs[key+'p015225'].calendar_note).toContain('十二月');
    expect(layout.paragraphs[key+'p015226'].calendar_note).toContain('四十九年');
    expect(layout.paragraphs[key+'p015227'].calendar_note).toContain('二十九日');
    expect(layout.paragraphs[key+'p015228'].calendar_note).toContain('准噶尔');
    expect(layout.paragraphs[key+'p015229'].calendar_note).toContain('惠伦');
  });

  it('checks the six lines from Agui through both Weiyong titles', () => {
    expect(layout.paragraphs[key+'p015230'].calendar_note).toContain('四月遣戍');
    expect(layout.paragraphs[key+'p015231'].calendar_note).toContain('安成');
    expect(layout.paragraphs[key+'p015232'].calendar_note).toContain('散秩大臣');
    expect(layout.paragraphs[key+'p015233'].calendar_note).toContain('轻车都尉');
    expect(layout.paragraphs[key+'p015234'].calendar_note).toContain('哈哴阿');
    expect(layout.paragraphs[key+'p015235'].calendar_note).toContain('二月丁丑');
  });

  it('checks the six lines from Engguldai through Xinyong', () => {
    expect(layout.paragraphs[key+'p015236'].calendar_note).toContain('宜图');
    expect(layout.paragraphs[key+'p015237'].calendar_note).toContain('程尼');
    expect(layout.paragraphs[key+'p015238'].calendar_note).toContain('朋春');
    expect(layout.paragraphs[key+'p015239'].calendar_note).toContain('另赏一等子');
    expect(layout.paragraphs[key+'p015240'].calendar_note).toContain('阿尔泰');
    expect(layout.paragraphs[key+'p015241'].calendar_note).toContain('初袭和复袭');
  });

  it('checks the last nine peerage notes in volume 168', () => {
    expect(layout.paragraphs[key+'p015242'].calendar_note).toContain('从子');
    expect(layout.paragraphs[key+'p015243'].calendar_note).toContain('阿尔塔西迪');
    expect(layout.paragraphs[key+'p015244'].calendar_note).toContain('岳瀞');
    expect(layout.paragraphs[key+'p015245'].calendar_note).toContain('文煇');
    expect(layout.paragraphs[key+'p015246'].calendar_note).toContain('荣堃');
    expect(layout.paragraphs[key+'p015247'].calendar_note).toContain('一等总兵官');
    expect(layout.paragraphs[key+'p015248'].calendar_note).toContain('田宅');
    expect(layout.paragraphs[key+'p015249'].calendar_note).toContain('白绘');
    expect(layout.paragraphs[key+'p015250'].calendar_note).toContain('十五年三月');
  });

  it('keeps disputed dates and kinship in the opening rows of volume 169', () => {
    expect(layout.paragraphs[key+'p015254'].calendar_note).toContain('巴珲岱');
    expect(layout.paragraphs[key+'p015255'].calendar_note).toContain('马官正');
    expect(layout.paragraphs[key+'p015256'].calendar_note).toContain('张承勋');
    expect(layout.paragraphs[key+'p015257'].calendar_note).toContain('图巴');
    expect(layout.paragraphs[key+'p015258'].calendar_note).toContain('九年四月');
  });

  it('distinguishes succession, court orders and posthumous titles in volume 169', () => {
    expect(layout.paragraphs[key+'p015259'].calendar_note).toContain('靖远成勇');
    expect(layout.paragraphs[key+'p015260'].calendar_note).toContain('勒保');
    expect(layout.paragraphs[key+'p015261'].calendar_note).toContain('初九日');
    expect(layout.paragraphs[key+'p015262'].calendar_note).toContain('杨焮');
    expect(layout.paragraphs[key+'p015263'].calendar_note).toContain('曾广銮');
    expect(layout.paragraphs[key+'p015264'].calendar_note).toContain('李经述');
    expect(layout.paragraphs[key+'p015265'].calendar_note).toContain('1912年1月26日');
  });

  it('separates death, succession and title dates for Tian Xiong through Shi Lang', () => {
    expect(layout.paragraphs[key+'p015266'].calendar_note).toContain('田象坤');
    expect(layout.paragraphs[key+'p015267'].calendar_note).toContain('十四年');
    expect(layout.paragraphs[key+'p015268'].calendar_note).toContain('左景祜');
    expect(layout.paragraphs[key+'p015269'].calendar_note).toContain('诸兰泰的弟弟');
    expect(layout.paragraphs[key+'p015270'].calendar_note).toContain('十五年七月');
    expect(layout.paragraphs[key+'p015271'].calendar_note).toContain('九月初十');
  });

  it('identifies corrected and disputed ranks at the end of volume 169', () => {
    expect(layout.paragraphs[key+'p015272'].calendar_note).toContain('嘉庆十年五月');
    expect(layout.paragraphs[key+'p015273'].calendar_note).toContain('何时晋等待考');
    expect(layout.paragraphs[key+'p015274'].calendar_note).toContain('同月晋一等');
    expect(layout.paragraphs[key+'p015275'].calendar_note).toContain('漕运总督');
    expect(layout.paragraphs[key+'p015276'].calendar_note).toContain('泉州降清');
    expect(layout.paragraphs[key+'p015277'].calendar_note).toContain('谭弘');
    expect(layout.paragraphs[key+'p015278'].calendar_note).toContain('无袭');
  });

  it('clarifies the first successions in volume 170', () => {
    expect(layout.paragraphs[key+'p015282'].calendar_note).toContain('康熙三十七年');
    expect(layout.paragraphs[key+'p015283'].calendar_note).toContain('次年八月');
    expect(layout.paragraphs[key+'p015284'].calendar_note).toContain('十月二十三日');
    expect(layout.paragraphs[key+'p015285'].calendar_note).toContain('十二月丁巳');
  });

  it('distinguishes appointments and succession dates in volume 170', () => {
    expect(layout.paragraphs[key+'p015286'].calendar_note).toContain('四十二年十二月');
    expect(layout.paragraphs[key+'p015287'].calendar_note).toContain('七月初十');
    expect(layout.paragraphs[key+'p015288'].calendar_note).toContain('八月三十日');
    expect(layout.paragraphs[key+'p015289'].calendar_note).toContain('曾广汉袭伯');
    expect(layout.paragraphs[key+'p015290'].calendar_note).toContain('官文继子');
  });

  it('checks disputed kinship and the Dunhui title in volume 170', () => {
    expect(layout.paragraphs[key+'p015291'].calendar_note).toContain('伊尔登兄孙');
    expect(layout.paragraphs[key+'p015292'].calendar_note).toContain('在卷173称孙');
    expect(layout.paragraphs[key+'p015293'].calendar_note).toContain('喜柱、七玺、朱亮');
    expect(layout.paragraphs[key+'p015294'].calendar_note).toContain('穆尔泰之子奇山');
    expect(layout.paragraphs[key+'p015295'].calendar_note).toContain('十二月癸亥');
  });

  it('checks the Shi family and the Chengwu title in volume 170', () => {
    expect(layout.paragraphs[key+'p015296'].calendar_note).toContain('赫达色');
    expect(layout.paragraphs[key+'p015297'].calendar_note).toContain('七年正月晋三等伯');
    expect(layout.paragraphs[key+'p015298'].calendar_note).toContain('父名观音保');
    expect(layout.paragraphs[key+'p015299'].calendar_note).toContain('九年二月甲申');
    expect(layout.paragraphs[key+'p015300'].calendar_note).toContain('七复一栏写作福海');
  });

  it('checks the Zhaoyi and Chengyi successions in volume 170', () => {
    expect(layout.paragraphs[key+'p015301'].calendar_note).toContain('亲侄子');
    expect(layout.paragraphs[key+'p015302'].calendar_note).toContain('线成仁');
    expect(layout.paragraphs[key+'p015303'].calendar_note).toContain('二年十二月叙云南军功');
    expect(layout.paragraphs[key+'p015304'].calendar_note).toContain('次年七月晋伯');
    expect(layout.paragraphs[key+'p015305'].calendar_note).toContain('哥哥复袭');
  });

  it('checks succession and title changes from Ertai to Wenfu in volume 170', () => {
    expect(layout.paragraphs[key+'p015306'].calendar_note).toContain('三十七年十二月丙子');
    expect(layout.paragraphs[key+'p015307'].calendar_note).toContain('十五年才罢配享');
    expect(layout.paragraphs[key+'p015308'].calendar_note).toContain('正月十一日病故');
    expect(layout.paragraphs[key+'p015309'].calendar_note).toContain('托布齐图');
    expect(layout.paragraphs[key+'p015310'].calendar_note).toContain('永保改袭三等轻车都尉');
  });

  it('checks the last six rows of volume 170', () => {
    expect(layout.paragraphs[key+'p015311'].calendar_note).toContain('当时任浙江提督');
    expect(layout.paragraphs[key+'p015312'].calendar_note).toContain('保瑞是保琳的弟弟');
    expect(layout.paragraphs[key+'p015313'].calendar_note).toContain('八月二十五日已称慕恩伯');
    expect(layout.paragraphs[key+'p015314'].calendar_note).toContain('周公仁袭伯');
    expect(layout.paragraphs[key+'p015315'].calendar_note).toContain('五月十七日马承荫再次投降');
    expect(layout.paragraphs[key+'p015316'].calendar_note).toContain('1685年1月17日');
  });

  it('checks the first six succession rows of volume 171', () => {
    expect(layout.paragraphs[key+'p015320'].calendar_note).toContain('德参济旺等率众归附');
    expect(layout.paragraphs[key+'p015321'].calendar_note).toContain('侄子祖泽润');
    expect(layout.paragraphs[key+'p015322'].calendar_note).toContain('色楞车臣、阿玉玺');
    expect(layout.paragraphs[key+'p015323'].calendar_note).toContain('张廷岳即库伦办事大臣');
    expect(layout.paragraphs[key+'p015324'].calendar_note).toContain('两份合为一等精奇尼哈番');
    expect(layout.paragraphs[key+'p015325'].calendar_note).toContain('沙锦');
  });

  it('distinguishes titles and repeated succession in volume 171', () => {
    expect(layout.paragraphs[key+'p015326'].calendar_note).toContain('白奇的生父');
    expect(layout.paragraphs[key+'p015327'].calendar_note).toContain('二等精奇尼哈番');
    expect(layout.paragraphs[key+'p015328'].calendar_note).toContain('杨桑阿之侄');
  });

  it('keeps all six first rows without headings and respects occupied columns', () => {
    const ids = ['164-1','165-1','165-2','165-3','165-4','165-5'].map(n => 'qing-shigao-v'+n);
    const first = [14761,14939,14970,15029,15036,15055];
    const headers = verifiedHeaders(layout,ids,[]);
    ids.forEach((id,i) => {
      expect(headers[id]).toEqual([]);
      expect(layout.paragraphs[key+'p0'+first[i]]).toMatchObject({table_id:id,row_index:0});
      expect(layout.tables[id].column_labels![0]).toBe('1');
    });
    const table = layout.tables[ids[0]];
    expect(table.rows[0][0].slice(0,3)).toEqual([0,1,3]);
    expect(table.rows[1][0][0]).toBe(1);
    expect(table.rows[2][0][0]).toBe(7);
    const p = {id:key+'p015055', kind:'table_row', content:'憫郡王〈文宗第二子。未命名，早薨，咸豐十一年追封〉'};
    expect(readingRow(p,layout)?.is_header).toBe(false);
    expect(readingRow({...p,content:p.content+'。'},layout)).toBeUndefined();
  });

  it('joins princely lineages only within the same original cell', () => {
    const rows = Object.values(layout.paragraphs).filter(r => /^qing-shigao-v16[1-5]-/.test(r.table_id));
    expect(rows).toHaveLength(1463);
    for (const row of rows) {
      const grid = layout.tables[row.table_id].rows[row.row_index];
      for (const ref of row.context_cells || []) {
        const other = layout.paragraphs[ref.paragraph_id];
        expect(other.table_id).toBe(row.table_id);
        expect(other.row_index).toBe(row.row_index);
        expect(row.fragments.some(([i]) => grid[i][0] === ref.column)).toBe(true);
        expect(other.fragments.some(([i,a,b]) => grid[i][0] === ref.column && a === ref.start && b === ref.end)).toBe(true);
      }
    }
    const p = {id:key+'p013574', kind:'table_row', content:'肇祖第一子。 \t妥羅'};
    const r = readingRow(p,layout,key+'s0162')!;
    expect(r.note_spans).toEqual([[0,6]]);
    expect(r.fragments).toEqual([[0,0,6],[1,8,10]]);
    expect(r.context_cells!.map(c => c.paragraph_id)).toEqual([key+'p013573',key+'p013575']);
    expect(readingRow({...p,content:p.content.trim()+'。'},layout)).toBeUndefined();
    expect(layout.tables['qing-shigao-v163-2'].column_labels![0]).toBe('玄');
  });

  it('checks both volumes continuously and flags only reviewed year discrepancies', () => {
    const rows = Object.values(layout.paragraphs).filter(r => r.calendar_year && /^qing-shigao-v17[45]$/.test(r.table_id));
    expect(rows.map(r => r.calendar_year)).toEqual(Array.from({length:276},(_,i)=>1636+i));
    expect(rows.filter(r => r.calendar_note).map(r => r.calendar_year)).toEqual([1829,1873,1896]);
  });
});

describe('Qing Grand Council annual rosters', () => {
  const layout = readingLayout('qing-shigao', '99ab36d27b5e')!;
  const key = 'qing-shigao-99ab36d27b5e-';

  it('checks each year heading, including the reign changes, and all subordinate entries', () => {
    const rows = Object.values(layout.paragraphs).filter(r => /^qing-shigao-v17[67]$/.test(r.table_id));
    expect(rows).toHaveLength(1324);
    const years = rows.filter(r => r.fragments[0][0] === 0).map(r => r.calendar_year);
    expect(years).toEqual(Array.from({length: 183}, (_, i) => 1729 + i));
    let year: number | undefined;
    for (const row of rows) {
      if (row.fragments[0][0] === 0) year = row.calendar_year;
      else expect(row.calendar_note).toMatch(/年 · ../);
      expect(row.calendar_year).toBe(year);
    }
  });

  it('preserves an individual link even when the year falls on the previous page', () => {
    const source = { id: key + 'p016605', kind: 'table_row', content: '黃鉞' };
    const row = readingRow(source, layout, key + 's0178')!;
    expect(row.calendar_year).toBe(1821);
    expect(row.calendar_note).toBe('道光元年 · 辛巳');
    expect(row.fragments).toEqual([[1, 0, 2]]);
    expect(readingRow({...source, content: '黃'}, layout)).toBeUndefined();
    expect(readingRow(source, layout, key + 's0177')).toBeUndefined();
  });
});

describe('Qing ministries', () => {
  const layout = readingLayout('qing-shigao', '99ab36d27b5e')!;
  const key = 'qing-shigao-99ab36d27b5e-';
  it('preserves the blank first header and the combined 1650 cell', () => {
    const table = layout.tables['qing-shigao-v178'];
    expect(table.columns).toBe(37);
    expect(table.header_paragraph_ids).toEqual([key + 'p017228']);
    expect(layout.paragraphs[key+'p017228'].fragments[0][0]).toBe(1);
    expect(table.rows[7][28].slice(0,3)).toEqual([28,2,1]);
    expect(table.rows[7][29][0]).toBe(30);
    expect(layout.paragraphs[key+'p017235'].calendar_year).toBe(1650);
    expect(verifiedHeaders(layout,[table.id],[])).toEqual({});
  });

  it('binds each late Qing office row to its own reform heading and year', () => {
    const years: number[] = [];
    for (const [start, width] of [[1901,51],[1903,54],[1905,60],[1906,39],[1909,39],[1910,40],[1911,24]]) {
      const t = layout.tables['qing-shigao-v196-'+start];
      expect(t.header_paragraph_ids).toHaveLength(1);
      expect(t.column_labels).toHaveLength(width);
      expect(t.rows[0][0].slice(0,3)).toEqual([0,1,2]);
      expect(t.rows[1][0][0]).toBe(1);
      for (const r of Object.values(layout.paragraphs)) {
        if (r.table_id !== t.id || !r.row_index) continue;
        years.push(r.calendar_year!);
        expect(t.rows[r.row_index].at(-1)![0]).toBe(width-1);
        expect(r.fragments.every(([i]) => i < t.rows[r.row_index].length)).toBe(true);
      }
    }
    expect(years).toEqual(Array.from({length:11},(_,i)=>1901+i));
    const labels = (y: number) => layout.tables['qing-shigao-v196-'+y].column_labels!;
    expect(labels(1903)[33]).toBe('禮部漢左侍郎');
    expect(labels(1905)[56]).toBe('都察院滿左副都御史');
    expect(labels(1906).slice(3,6)).toEqual(['外務部尚書','吏部尚書','民政部尚書']);
    expect(labels(1911).at(-1)).toBe('理藩部副大臣');
  });

  it('binds all provincial appointments to the current header, including blank offices', () => {
    for (let v = 197; v <= 208; v++) {
      const slot = (v-197)%4;
      const from = v === 205 ? 1662 : [1644,1736,1796,1851][slot];
      const to = [1735,1795,1850,1911][slot];
      const rows = Object.values(layout.paragraphs).filter(p =>
        p.table_id.startsWith('qing-shigao-v'+v+'-') && p.row_index);
      expect(rows.map(r=>r.calendar_year)).toEqual(Array.from({length:to-from+1},(_,i)=>from+i));
      for (const r of rows) {
        const t = layout.tables[r.table_id];
        expect(t.column_labels).toHaveLength(t.columns);
        expect(r.fragments.every(([i]) => i < t.rows[r.row_index].length)).toBe(true);
        expect(t.rows[r.row_index][0][0]).toBe(v===197 || v===201 ? 1 : 0);
      }
    }
    const row = layout.paragraphs[key+'p017652'];
    expect(row.fragments.map(f=>f[0])).toEqual([1,2,3,4,5,6,7]);
    expect(layout.tables[row.table_id].column_labels![2]).toBe('淮揚');
    expect(layout.tables['qing-shigao-v197-1646'].column_labels!.slice(-2)).toEqual(['淮揚','總河']);
    expect(layout.tables['qing-shigao-v204-1875'].column_labels![9]).toBe('臺灣');
    expect(layout.tables['qing-shigao-v204-1909'].column_labels).not.toContain('臺灣');
  });

  it('explains early governor headings and keeps the original cell positions', () => {
    const labels = (y: number) => layout.tables['qing-shigao-v197-'+y].column_labels!;
    expect(labels(1661).slice(16,19)).toEqual(['雲貴','雲南','貴州']);
    expect(labels(1662).slice(4,7)).toEqual(['山西','河南','陝西']);
    for (const [suffix,name] of Object.entries({
      '017650':'杨方兴', '017664':'佟养甲', '017674':'郎廷佐', '017676':'郎廷佐',
      '017678':'郎廷佐', '017682':'河道总督', '017683':'卞三元', '017685':'白秉真',
    })) {
      expect(layout.paragraphs[key+'p'+suffix].calendar_note).toContain(name);
    }
  });

  it('keeps the river governor separate from the 1684 grain transport note', () => {
    const p = layout.paragraphs[key+'p017730'];
    expect(layout.tables[p.table_id].column_labels!.slice(-2)).toEqual(['總漕','總河']);
    expect(p.fragments.slice(-3)).toEqual([[7,80,82],[8,84,86],[7,86,104]]);
    expect(p.calendar_note).toContain('罢职的是邵甘');
    expect(layout.paragraphs[key+'p017746'].calendar_note).toContain('振甲');
  });

  it('explains conflicting dates and province labels without rewriting the source', () => {
    const p = (n: string) => layout.paragraphs[key+'p0'+n];
    expect(p('17770').calendar_note).toContain('1703年');
    expect(p('17774').calendar_note).toContain('广东广西总督');
    expect(p('17774').calendar_note).toContain('邵穆布');
    expect(p('17804').calendar_note).toContain('署河道总督');
    expect(p('17820').calendar_note).toContain('七年春去世');
    expect(p('17832').calendar_note).toContain('1729年');
  });

  it('distinguishes provincial offices from river and grain transport duties', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17822')).toContain('沈廷正');
    expect(note('17822')).toContain('齐苏勒');
    expect(note('17836')).toContain('補熙補');
    expect(note('17838')).toContain('查克丹');
    expect(note('17848')).toContain('陕甘');
    expect(note('17849')).toContain('次日任命方观承');
  });

  it('keeps different accounts of Qianlong appointments visible by year', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17863')).toContain('鄂弼');
    expect(note('17868')).toContain('三月丙戌');
    expect(note('17876')).toContain('四十四年才去世');
    expect(note('17879')).toContain('图思德');
    expect(note('17887')).toContain('读作书麟');
    expect(note('17895')).toContain('十月甲申革');
  });

  it('preserves Jiaqing dates, acting offices and variant names', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17899')).toContain('七月辛亥');
    expect(note('17901')).toContain('刑部尚书');
    expect(note('17904')).toContain('熊枚署理');
    expect(note('17908')).toContain('李亨特');
    expect(note('17911')).toContain('赴任途中去世');
    expect(note('17916')).toContain('章煦署');
    expect(note('17922')).toContain('叶观潮复任');
    expect(note('17923')).toContain('成龄');
  });

  it('preserves Daoguang variants, overlapping appointments and changes of reign', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17928')).toContain('十二與戊辰');
    expect(note('17932')).toContain('杨遇春');
    expect(note('17937')).toContain('麟庆');
    expect(note('17943')).toContain('陈銮');
    expect(note('17946')).toContain('廖鸿荃');
    expect(note('17948')).toContain('调任两广');
    expect(note('17949')).toContain('陕西巡抚');
    expect(note('17951')).toContain('三月乙未');
    expect(note('17954')).toContain('次年才改元咸丰');
  });

  it('preserves Xianfeng dates, acting posts and the vacant southern river column', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17958')).toContain('舒兴阿');
    expect(note('17959')).toContain('徐广缙');
    expect(note('17960')).toContain('两人都遇难');
    expect(note('17961')).toContain('正月丁卯');
    expect(note('17964')).toContain('十二月己未');
    expect(note('17967')).toContain('东纯');
    expect(note('17968')).toContain('骆秉章');
  });

  it('keeps Tongzhi chronology variants and distinguishes acting appointments', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17970')).toContain('河东河道');
    expect(note('17977')).toContain('还没有动身');
    expect(note('17978')).toContain('七月');
    expect(note('17980')).toContain('没有到任漕运总督');
    expect(note('17981')).toContain('岑毓英');
    expect(note('17982')).toContain('甲戌');
    expect(note('17982')).toContain('十二月癸酉');
  });

  it('keeps late Qing variants, the Xuantong column change and year boundary', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('17984')).toContain('东三省');
    expect(note('17997')).toContain('合龙');
    expect(note('18007')).toContain('九月恢复');
    expect(note('18010')).toContain('沈瑜庆');
    expect(note('18011')).toContain('吳重熹');
    expect(note('18019')).toContain('第六栏');
    expect(note('18021')).toContain('江寧');
    expect(note('18021')).toContain('公历1912年');
  });

  it('explains Shunzhi office changes and disputed dates in the provincial governor table', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18025')).toContain('宋权');
    expect(note('18033')).toContain('三月辛未');
    expect(note('18041')).toContain('登莱');
    expect(note('18045')).toContain('正月');
    expect(note('18053')).toContain('壬寅');
    expect(note('18053')).toContain('壬申');
    expect(note('18053')).toContain('卷178');
    expect(note('18057')).toContain('不再单列');
    expect(note('18059')).toContain('调往江宁');
  });

  it('explains gaps, appointments and names in the first twenty Kangxi years', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18061')).toContain('江西巡抚');
    expect(note('18073')).toContain('张德地');
    expect(note('18083')).toContain('接到消息');
    expect(note('18085')).toContain('连续五年');
    expect(note('18089')).toContain('玛祜');
    expect(note('18095')).toContain('杨雍建');
    expect(note('18097')).toContain('山西永宁');
    expect(note('18099')).toContain('同名');
  });

  it('distinguishes names, changed headings and disputed deaths in mid-Kangxi rows', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18109')).toContain('振甲');
    expect(note('18111')).toContain('表头还写江宁');
    expect(note('18113')).toContain('很難巡撫');
    expect(note('18113')).toContain('五月自缢');
    expect(note('18115')).toContain('改为江苏');
    expect(note('18121')).toContain('年遐龄');
    expect(note('18133')).toContain('李鈵');
    expect(note('18137')).toContain('尚未到任');
    expect(note('18139')).toContain('马如龙');
  });

  it('keeps late Kangxi office changes and conflicting dates on their own rows', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18141')).toContain('马如龙');
    expect(note('18145')).toContain('五月辛酉');
    expect(note('18153')).toContain('蒋陈锡');
    expect(note('18157')).toContain('王昭度');
    expect(note('18159')).toContain('未能赴任');
    expect(note('18163')).toContain('湖南巡抚');
    expect(note('18169')).toContain('闰三月');
    expect(note('18173')).toContain('兼管巡抚');
    expect(note('18181')).toContain('次年才改元');
  });

  it('keeps Yongzheng corrections distinct from source cells and dated appointments', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18183')).toContain('裴幰度');
    expect(note('18185')).toContain('直隶总督');
    expect(note('18187')).toContain('李绂');
    expect(note('18191')).toContain('钟保是人名');
    expect(note('18193')).toContain('郭沭');
    expect(note('18195')).toContain('闰七月');
    expect(note('18197')).toContain('陳世倕');
    expect(note('18199')).toContain('梳浙江巡撫');
    expect(note('18203')).toContain('八月丁卯');
    expect(note('18207')).toContain('杨馝');
    expect(note('18207')).toContain('傅德');
  });

  it('separates early Qianlong appointments and readings from the provincial cells', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18211')).toContain('贵州留空');
    expect(note('18212')).toContain('元展成');
    expect(note('18213')).toContain('西安巡抚');
    expect(note('18214')).toContain('徐士林');
    expect(note('18215')).toContain('是人名');
    expect(note('18216')).toContain('准假省亲');
    expect(note('18217')).toContain('从山西调任安徽');
    expect(note('18218')).toContain('没有赴任');
    for (const id of ['18219', '18220', '18221']) {
      expect(note(id)).toContain('傅恆');
      expect(note(id)).toContain('阿里衮');
    }
  });

  it('keeps disputed destinations and temporary appointments visible in Qianlong years 12 to 21', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18222')).toContain('贵州一格');
    expect(note('18223')).toContain('准泰调山东，阿里衮调山西');
    expect(note('18224')).toContain('衛哲治山東巡撫');
    expect(note('18225')).toContain('留在安徽');
    expect(note('18226')).toContain('庚寅');
    expect(note('18227')).toContain('胡宝瑔');
    expect(note('18228')).toContain('定常');
    expect(note('18229')).toContain('四川栏');
    expect(note('18230')).toContain('还没动身');
    expect(note('18231')).toContain('蒋炳署理湖南');
  });

  it('shows changes of office and variant names in Qianlong years 22 to 32', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18232')).toContain('劉慥暫護');
    expect(note('18233')).toContain('吴士功');
    expect(note('18234')).toContain('七月');
    expect(note('18235')).toContain('常钧署理江西');
    expect(note('18236')).toContain('託庸關係巡撫');
    expect(note('18237')).toContain('浙江海塘');
    expect(note('18238')).toContain('阿尔泰接任');
    expect(note('18239')).toContain('移驻兰州');
    expect(note('18240')).toContain('闰二月戊辰');
    expect(note('18241')).toContain('次日接任');
    expect(note('18242')).toContain('十一月又调回湖北');
  });

  it('distinguishes the dates of the outgoing and incoming governors in Qianlong years 33 to 44', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18243')).toContain('改派文绶');
    expect(note('18244')).toContain('六月丙辰');
    expect(note('18245')).toContain('吴达善');
    expect(note('18246')).toContain('三月戊午');
    expect(note('18247')).toContain('勒尔谨');
    expect(note('18248')).toContain('十一月壬申');
    expect(note('18249')).toContain('荣柱继续照管');
    expect(note('18250')).toContain('走到贵州');
    expect(note('18251')).toContain('次日癸丑');
    expect(note('18252')).toContain('回原任');
    expect(note('18253')).toContain('礼部侍郎');
    expect(note('18254')).toContain('七月乙未');
  });

  it('keeps variant readings and acting appointments distinct in Qianlong years 45 to 60', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18255')).toContain('颜希深');
    expect(note('18256')).toContain('仍暂管湖南');
    expect(note('18257')).toContain('国泰');
    expect(note('18258')).toContain('广西巡抚朱椿');
    expect(note('18259')).toContain('陆耀');
    expect(note('18260')).toContain('次日又改调湖南');
    expect(note('18261')).toContain('正式升任');
    expect(note('18262')).toContain('麟書');
    expect(note('18263')).toContain('鄭源璹辛巳海寧');
    expect(note('18264')).toContain('次日癸酉');
    expect(note('18265')).toContain('十一月丁丑');
    expect(note('18266')).toContain('郑源璹护理');
    expect(note('18267')).toContain('十二月再调浙江');
    expect(note('18268')).toContain('八月庚午');
    expect(note('18269')).toContain('姚棻尋回');
    expect(note('18270')).toContain('都写成林');
    expect(note('18270')).toContain('没有赴任');
  });

  it('preserves the distinction between row year and appointment in early Jiaqing', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18274')).toContain('辛丑');
    expect(note('18275')).toContain('暂护江西');
    expect(note('18276')).toContain('高杞');
    expect(note('18277')).toContain('嘉庆五年二月壬寅');
    expect(note('18278')).toContain('琅玕');
    expect(note('18279')).toContain('和瑛');
    expect(note('18280')).toContain('九月乙亥');
    expect(note('18281')).toContain('请假探亲');
    expect(note('18282')).toContain('孙玉庭回广西');
    expect(note('18283')).toContain('闰六月癸未');
    expect(note('18284')).toContain('因病推辞');
    expect(note('18285')).toContain('次年才抵达');
    expect(note('18286')).toContain('还没到贵州');
    expect(note('18287')).toContain('「丁午」不合干支');
    expect(note('18288')).toContain('回任浙江巡抚');
  });

  it('keeps names, leave and conflicting dates clear in Jiaqing years 16 to 25', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18289')).toContain('没到任');
    expect(note('18290')).toContain('景敏');
    expect(note('18291')).toContain('李奕畴');
    expect(note('18292')).toContain('「陳豫」指陈预');
    expect(note('18292')).toContain('陈大文');
    expect(note('18293')).toContain('兵部栏记戊戌');
    expect(note('18294')).toContain('六月又调回湖北');
    expect(note('18295')).toContain('留任云南');
    expect(note('18296')).toContain('临海案');
    expect(note('18297')).toContain('没有赴任');
    expect(note('18298')).toContain('帅承瀛');
  });

  it('keeps Daoguang patrol names, acting terms and dates traceable in years 1 to 15', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18300')).toContain('孙尔准回安徽');
    expect(note('18301')).toContain('恢复程姓');
    expect(note('18302')).toContain('嵩溥');
    expect(note('18303')).toContain('福緜');
    expect(note('18304')).toContain('吴荣光请假');
    expect(note('18305')).toContain('正式任命');
    expect(note('18306')).toContain('贺长龄');
    expect(note('18307')).toContain('热河都统');
    expect(note('18308')).toContain('吴光悦');
    expect(note('18309')).toContain('阿勒精阿');
    expect(note('18310')).toContain('史谱');
    expect(note('18311')).toContain('邱鸣泰被降职');
    expect(note('18312')).toContain('次日壬寅');
    expect(note('18313')).toContain('栗毓美');
    expect(note('18314')).toContain('八月庚辰');
  });

  it('preserves variant names and distinguishes appointments from arrival in Daoguang years 16 to 30', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18315')).toContain('汤金钊');
    expect(note('18316')).toContain('龚绶');
    expect(note('18317')).toContain('赵炳言');
    expect(note('18318')).toContain('也没赴任');
    expect(note('18319')).toContain('程楙采');
    expect(note('18320')).toContain('都写湖北');
    expect(note('18321')).toContain('孙善宝');
    expect(note('18322')).toContain('管遹群');
    expect(note('18323')).toContain('王笃');
    expect(note('18324')).toContain('陕甘总督');
    expect(note('18325')).toContain('陆荫奎');
    expect(note('18325')).toContain('杨以增');
    expect(note('18326')).toContain('张澧中');
    expect(note('18327')).toContain('刘喜海');
    expect(note('18328')).toContain('守丧期满');
    expect(note('18329')).toContain('病逝于潮州');
  });

  it('keeps Xianfeng patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18333')).toContain('王植五月');
    expect(note('18334')).toContain('李僡');
    expect(note('18335')).toContain('刘裕鉁');
    expect(note('18336')).toContain('解除署任');
    expect(note('18337')).toContain('陆元烺');
    expect(note('18338')).toContain('暂护');
    expect(note('18339')).toContain('江国霖');
    expect(note('18340')).toContain('徐之铭');
    expect(note('18341')).toContain('瑞璸');
    expect(note('18342')).toContain('黄赞汤');
    expect(note('18343')).toContain('李续宜调回安徽');
  });

  it('keeps Tongzhi patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18345')).toContain('三月署理');
    expect(note('18346')).toContain('仍留在军中');
    expect(note('18347')).toContain('唐训方');
    expect(note('18348')).toContain('赵长龄');
    expect(note('18349')).toContain('蒋益澧');
    expect(note('18350')).toContain('郭柏荫');
    expect(note('18351')).toContain('三月癸丑');
    expect(note('18352')).toContain('初三日');
    expect(note('18353')).toContain('二十二日');
    expect(note('18354')).toContain('闽浙总督');
    expect(note('18355')).toContain('恩锡');
    expect(note('18356')).toContain('王凯泰');
    expect(note('18357')).toContain('调安徽');
    expect(note('18358')).toContain('原表');
    expect(layout.tables['qing-shigao-v204-1875'].column_labels!.slice(12, 14)).toEqual(['湖北','湖南']);
  });

  it('keeps early Guangxu patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18359')).toContain('陕西巡抚');
    expect(note('18360')).toContain('李文敏');
    expect(note('18361')).toContain('葛品连');
    expect(note('18362')).toContain('吴赞诚');
    expect(note('18363')).toContain('李明墀');
    expect(note('18364')).toContain('葆亨');
    expect(note('18365')).toContain('黎培敬');
    expect(note('18366')).toContain('任道镕');
    expect(note('18367')).toContain('徐延旭');
    expect(note('18368')).toContain('暂缓交卸');
    expect(note('18369')).toContain('改设台湾巡抚');
    expect(note('18370')).toContain('阿克达春');
  });

  it('keeps mid Guangxu patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18371')).toContain('李秉衡仍');
    expect(note('18372')).toContain('刚毅从山西');
    expect(note('18373')).toContain('沈晋祥');
    expect(note('18374')).toContain('五月十五日');
    expect(note('18375')).toContain('劉錦棠代');
    expect(note('18376')).toContain('刘树堂');
    expect(note('18377')).toContain('二月二十八日');
    expect(note('18378')).toContain('谭中丞奏稿');
    expect(note('18379')).toContain('新疆图志');
    expect(note('18380')).toContain('上年获任');
    expect(note('18381')).toContain('嵩昆');
    expect(note('18382')).toContain('九月戊辰复设');
  });

  it('keeps late Guangxu patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18383')).toContain('何枢两次');
    expect(note('18384')).toContain('张绍华');
    expect(note('18385')).toContain('李绍芬');
    expect(note('18386')).toContain('哈密');
    expect(note('18387')).toContain('俞廉三');
    expect(note('18388')).toContain('庚子');
    expect(note('18389')).toContain('岑春蓂');
  });

  it('keeps final Qing patrol names, dates and interim appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18390')).toContain('岑春蓂');
    expect(note('18391')).toContain('程德全');
    expect(note('18392')).toContain('继昌');
    expect(note('18394')).toContain('早列了一年');
    expect(note('18395')).toContain('沈秉堃');
    expect(note('18396')).toContain('1912年');
  });

  it('keeps Kangxi garrison appointments and namesakes traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18400')).toContain('1659年');
    expect(note('18416')).toContain('安珠护');
    expect(note('18421')).toContain('伊巴汉');
    expect(note('18427')).toContain('已经是六月');
    expect(note('18434')).toContain('宗室费扬固');
    expect(note('18436')).toContain('苏努署理');
    expect(note('18437')).toContain('晚列了一年');
    expect(note('18439')).toContain('沙纳海');
  });

  it('keeps later Kangxi and Yongzheng garrison records traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18449')).toContain('礼部尚书');
    expect(note('18453')).toContain('去世的消息');
    expect(note('18458')).toContain('陈太');
    expect(note('18462')).toContain('乌里雅苏台');
    expect(note('18469')).toContain('哈达');
    expect(note('18471')).toContain('塔尔岱');
    expect(note('18472')).toContain('杜赉');
    expect(note('18473')).toContain('阿尔逊');
    expect(note('18474')).toContain('署理');
  });

  it('keeps early Qianlong garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18478')).toContain('二十四个职官栏');
    expect(note('18479')).toContain('归化新城');
    expect(note('18480')).toContain('驻防哈密总统提督');
    expect(note('18481')).toContain('《杭奕禄传》');
    expect(note('18482')).toContain('伊勒慎');
    expect(note('18483')).toContain('鄂尔达');
    expect(note('18485')).toContain('傅森');
    expect(note('18486')).toContain('次日丁酉');
  });

  it('keeps Qianlong garrison replacements and acting officers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18488')).toContain('「七十」');
    expect(note('18489')).toContain('达尔党阿');
    expect(note('18490')).toContain('古北口');
    expect(note('18491')).toContain('八十五是人名');
    expect(note('18492')).toContain('还没到');
    expect(note('18493')).toContain('永兴');
    expect(note('18494')).toContain('卒讯');
    expect(note('18496')).toContain('先署理盛京将军');
    expect(note('18497')).toContain('十月丙寅');
  });

  it('keeps mid Qianlong garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18498')).toContain('保云');
    expect(note('18499')).toContain('萨拉善');
    expect(note('18500')).toContain('扎隆阿');
    expect(note('18501')).toContain('德舒');
    expect(note('18502')).toContain('对调');
    expect(note('18503')).toContain('察哈尔都统');
    expect(note('18504')).toContain('伊犁将军');
    expect(note('18505')).toContain('七十五是人名');
    expect(note('18506')).toContain('伍弥泰');
    expect(note('18507')).toContain('闰二月辛亥');
  });

  it('keeps Qianlong Ili appointments and Dihua office changes traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18508')).toContain('乌勒登');
    expect(note('18509')).toContain('舍图肯');
    expect(note('18510')).toContain('尹勒图');
    expect(note('18511')).toContain('伊尔图');
    expect(note('18512')).toContain('青海办事大臣');
    expect(note('18513')).toContain('改设参赞大臣');
    expect(note('18514')).toContain('车布登扎布');
    expect(note('18515')).toContain('实麟去库车');
    expect(note('18516')).toContain('阿克苏栏仍空着');
    expect(note('18517')).toContain('申保仍协助办事');
  });

  it('keeps later Qianlong garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18518')).toContain('巴林王巴图');
    expect(note('18519')).toContain('恒山保');
    expect(note('18520')).toContain('暂管');
    expect(note('18521')).toContain('克勤郡王');
    expect(note('18522')).toContain('乌什哈达');
    expect(note('18523')).toContain('巴图暂署');
    expect(note('18524')).toContain('佟佳氏');
    expect(note('18525')).toContain('图思义');
    expect(note('18526')).toContain('苏木克');
    expect(note('18527')).toContain('佛住');
  });

  it('keeps last Qianlong transfers and corrections in the Tibet column traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18528')).toContain('改设参赞大臣');
    expect(note('18529')).toContain('列早了一年');
    expect(note('18530')).toContain('接替普福');
    expect(note('18531')).toContain('伍弥乌逊');
    expect(note('18532')).toContain('雅满泰赴藏');
    expect(note('18533')).toContain('佛住');
    expect(note('18534')).toContain('普福');
    expect(note('18535')).toContain('吉林副都统');
    expect(note('18536')).toContain('十二與');
    expect(note('18537')).toContain('图桑阿');
  });

  it('keeps early Jiaqing garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18541')).toContain('九月戊午调任');
    expect(note('18542')).toContain('将军图桑阿');
    expect(note('18543')).toContain('鄂奇泰');
    expect(note('18544')).toContain('奎舒短暂接任');
    expect(note('18545')).toContain('本年闰四月');
    expect(note('18546')).toContain('八品领催');
    expect(note('18547')).toContain('多善');
    expect(note('18548')).toContain('秀林调回吉林');
    expect(note('18549')).toContain('四月戊子');
    expect(note('18550')).toContain('成林调往伊犁');
  });

  it('keeps mid Jiaqing garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18551')).toContain('壬戌');
    expect(note('18552')).toContain('公峨');
    expect(note('18553')).toContain('两天后');
    expect(note('18554')).toContain('斌静');
    expect(note('18555')).toContain('改设');
    expect(note('18556')).toContain('隐瞒灾情');
    expect(note('18557')).toContain('帮办大臣');
    expect(note('18558')).toContain('次年二月');
    expect(note('18559')).toContain('十二月丙午');
    expect(note('18560')).toContain('长龄传');
  });

  it('keeps Jiaqing and Daoguang garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18561')).toContain('成书');
    expect(note('18562')).toContain('纳尔松阿');
    expect(note('18563')).toContain('秀宁');
    expect(note('18564')).toContain('嵩安');
    expect(note('18565')).toContain('长庆');
    expect(note('18567')).toContain('马兰镇总兵');
    expect(note('18568')).toContain('松箖');
    expect(note('18569')).toContain('祭葬');
    expect(note('18570')).toContain('仓场侍郎');
    expect(note('18571')).toContain('十二月癸亥');
  });

  it('keeps mid Daoguang garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18572')).toContain('印登额');
    expect(note('18573')).toContain('巴里坤总兵');
    expect(note('18574')).toContain('果齐斯欢');
    expect(note('18575')).toContain('壁昌');
    expect(note('18576')).toContain('玉英');
    expect(note('18577')).toContain('移驻叶尔羌');
    expect(note('18578')).toContain('喀什噶尔领队');
    expect(note('18579')).toContain('对调');
    expect(note('18580')).toContain('文蔚');
    expect(note('18581')).toContain('奇明保');
  });

  it('keeps late Daoguang garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18582')).toContain('富呢扬阿');
    expect(note('18583')).toContain('祥康');
    expect(note('18584')).toContain('四川总督');
    expect(note('18585')).toContain('廉敬调成都');
    expect(note('18586')).toContain('联顺');
    expect(note('18587')).toContain('奕兴和奕湘');
    expect(note('18588')).toContain('九月才正式任命');
    expect(note('18589')).toContain('禄普');
    expect(note('18590')).toContain('大理寺少卿书元');
    expect(note('18591')).toContain('因病未能赴任');
  });

  it('keeps final Daoguang garrison assignments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18592')).toContain('桂良传');
    expect(note('18593')).toContain('盛埙署理');
    expect(note('18594')).toContain('三月才实授');
    expect(note('18595')).toContain('奉召的是明训');
    expect(note('18596')).toContain('文宗本纪');
  });

  it('keeps early Xianfeng garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18600')).toContain('察哈尔都统');
    expect(note('18601')).toContain('《文蔚传》');
    expect(note('18602')).toContain('文斌');
    expect(note('18603')).toContain('塔尔巴哈台');
    expect(note('18604')).toContain('柏葰');
  });

  it('keeps late Xianfeng garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18605')).toContain('领队大臣');
    expect(note('18606')).toContain('闰五月');
    expect(note('18607')).toContain('七月丁丑');
    expect(note('18608')).toContain('特普钦');
    expect(note('18609')).toContain('景纹');
    expect(note('18610')).toContain('景纶');
  });

  it('keeps Tongzhi garrison dates and acting appointments traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18612')).toContain('未任');
    expect(note('18613')).toContain('文兴');
    expect(note('18614')).toContain('文永');
    expect(note('18615')).toContain('闰五月');
    expect(note('18616')).toContain('六月');
    expect(note('18617')).toContain('布伦托海');
    expect(note('18618')).toContain('额勒和布');
    expect(note('18619')).toContain('十一月丁丑');
    expect(note('18620')).toContain('豫师');
    expect(note('18621')).toContain('景廉');
    expect(note('18622')).toContain('常顺');
    expect(note('18623')).toContain('承继');
    expect(note('18624')).toContain('丰绅');
  });

  it('keeps early Guangxu garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18626')).toContain('三月丙寅');
    expect(note('18627')).toContain('本年实授');
    expect(note('18628')).toContain('恒训接替额勒和布');
    expect(note('18629')).toContain('金运昌暂代');
    expect(note('18630')).toContain('丰绅尚未交卸');
    expect(note('18631')).toContain('桂祥代署参赞');
  });

  it('keeps Xinjiang reorganization and Guangxu garrison notes traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18632')).toContain('岐元调成都');
    expect(note('18633')).toContain('李愼就是李慎');
    expect(note('18634')).toContain('继格到任前');
    expect(note('18635')).toContain('喀喇沙尔在八年');
    expect(note('18636')).toContain('锡纶从塔尔巴哈台');
    expect(note('18637')).toContain('十四年才实授');
    expect(note('18638')).toContain('保留原职');
  });

  it('keeps Guangxu handoffs and simultaneous postings traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18639')).toContain('库车殉难');
    expect(note('18640')).toContain('双寿虽获任');
    expect(note('18641')).toContain('次日丙子');
    expect(note('18642')).toContain('奎顺暂署');
    expect(note('18643')).toContain('仁进冈');
    expect(note('18644')).toContain('任命庆裕');
    expect(note('18645')).toContain('恩泽才接办黑龙江');
  });

  it('keeps late Guangxu transfers and variant names traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18646')).toContain('增祺手里接办黑龙江');
    expect(note('18647')).toContain('费莫氏');
    expect(note('18648')).toContain('联魁署理');
    expect(note('18649')).toContain('正黄旗满洲副都统');
    expect(note('18650')).toContain('都写瑞洵');
    expect(note('18651')).toContain('庆善正月获任');
    expect(note('18652')).toContain('江宁将军信恪');
  });

  it('keeps final Guangxu garrison transfers traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18653')).toContain('归化城副都统文瑞');
    expect(note('18654')).toContain('先记三月癸亥');
    expect(note('18655')).toContain('锡恒担任这个新职');
    expect(note('18656')).toContain('本纪记己酉');
    expect(note('18657')).toContain('新疆巡抚名叫联魁');
    expect(note('18658')).toContain('赵尔巽、达桂到五月才交卸');
    expect(note('18659')).toContain('前三栏留空');
  });

  it('keeps Xuantong garrison offices and cross-year annotations traceable', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18661')).toContain('第七和第十栏');
    expect(note('18662')).toContain('上年署伊犁');
    expect(note('18663')).toContain('1912年三月');
  });

  it('anchors envoy continuations to the year cell across page boundaries', () => {
    for (const [volume, first, count, continued] of [[212, 1875, 73, 35], [213, 1861, 115, 62]]) {
      const t = layout.tables['qing-shigao-v' + volume];
      const rows = Object.values(layout.paragraphs).filter(p => p.table_id === t.id);
      expect(rows.length).toBe(count);
      expect(rows.filter(p => p.context_cells)).toHaveLength(continued);
      expect(rows.filter(p => p.calendar_year && !p.context_cells).map(p => p.calendar_year))
        .toEqual(Array.from({length: 1912 - first}, (_, i) => first + i));
      for (const row of rows) {
        const owner = row.context_cells?.[0];
        if (!owner) continue;
        const anchor = layout.paragraphs[owner.paragraph_id];
        expect(anchor.calendar_year).toBe(row.calendar_year);
        expect(t.rows[row.row_index][0][0]).toBe(1);
        expect(row.row_index + owner.rowspan).toBe(anchor.row_index + t.rows[anchor.row_index][0][2]);
      }
    }
  });

  it('distinguishes Spain and Japan and preserves a shared Swedish and Norwegian header', () => {
    const sent = layout.tables['qing-shigao-v212'];
    const received = layout.tables['qing-shigao-v213'];
    expect(received.header_paragraph_ids).toEqual([key + 'p019045', key + 'p019046']);
    expect(received.column_labels![6]).toBe('瑞典、挪威');
    expect(received.column_labels![9]).toBe('西班牙');
    expect(sent.column_labels![7]).toBe('西班牙');
    expect(sent.column_labels![11]).toBe('日本');
    expect(layout.paragraphs[key + 'p018972'].context_cells![0].paragraph_id).toBe(key + 'p018971');
    expect(layout.paragraphs[key + 'p018974'].fragments.map(([ci]) => sent.rows[4][ci][0])).toEqual([2,11]);
    expect(layout.paragraphs[key + 'p018979'].calendar_note).toContain('己卯');
    expect(layout.paragraphs[key + 'p019035'].calendar_note).toContain('戊申');
    expect(layout.paragraphs[key + 'p019087'].calendar_note).toContain('缺字');
  });

  it('checks early-envoy-annotations against the cross-row notes', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('18979')).toContain('十二月');
    expect(note('18987')).toContain('荷兰');
    expect(note('18993')).toContain('李兴锐');
    expect(note('18997')).toContain('侍讲');
  });

  it('checks late-envoy-annotations against the cross-row notes', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('19015')).toContain('张亨嘉');
    expect(note('19024')).toContain('西班牙');
    expect(note('19040')).toContain('四月辛卯');
    expect(note('19041')).toContain('陆征祥');
    expect(note('19042')).toContain('劉鏡人');
  });

  it('checks incoming-envoy-annotations against the cross-row notes', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('19047')).toContain('驻使');
    expect(note('19048')).toContain('普鲁士');
    expect(note('19061')).toContain('勞文羅斯');
    expect(note('19070')).toContain('没有闰六月');
    expect(note('19076')).toContain('布策');
    expect(note('19083')).toContain('奥地利和西班牙');
    expect(note('19087')).toContain('宍戶璣');
    expect(note('19089')).toContain('两人');
  });

  it('checks incoming-envoy-names against the cross-row notes', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('19098')).toContain('卢嘉德');
    expect(note('19101')).toContain('島田胤則');
    expect(note('19105')).toContain('恭思当');
    expect(note('19115')).toContain('闊雷明');
    expect(note('19116')).toContain('阔雷明');
    expect(note('19121')).toContain('橋口直右衛門');
    expect(note('19124')).toContain('Llaberia');
    expect(note('19125')).toContain('林董');
  });

  it('checks late-incoming-envoys against the cross-row notes', () => {
    const note = (id: string) => layout.paragraphs[key + 'p0' + id].calendar_note;
    expect(note('19127')).toContain('脱漏');
    expect(note('19129')).toContain('海靖');
    expect(note('19139')).toContain('1900年');
    expect(note('19141')).toContain('韩国');
    expect(note('19153')).toContain('瑞典使臣');
    expect(note('19156')).toContain('1909年');
    expect(note('19158')).toContain('比利时');
  });

  it('covers both 1644–1900 series without filling unused year groups', () => {
    for (const lower of [0,1]) {
      const years: number[] = [];
      const warnings: string[] = [];
      for (let v = 178 + lower; v <= 195; v += 2) {
        const table = layout.tables['qing-shigao-v'+v];
        expect(table.columns).toBe(lower ? 32 : 37);
        for (const r of Object.values(layout.paragraphs)) {
          if (r.table_id !== table.id || !r.row_index) continue;
          if (r.calendar_note) warnings.push(r.calendar_note);
          const used = new Set(r.fragments.map(([i]) => i));
          for (const start of lower ? [0,11,22] : [0]) {
            if (used.has(start)) years.push(r.calendar_year! + start/11);
          }
        }
      }
      expect(years).toEqual(Array.from({length:257},(_,i)=>1644+i));
      expect(warnings.join('').match(/按年号推算/g) ?? []).toHaveLength(lower ? 5 : 0);
    }
  });
});
