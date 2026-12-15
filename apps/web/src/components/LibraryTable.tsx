import type { LibraryParagraph } from "@histree/shared-types";
import { useId, useRef, type ReactNode } from "react";

/** Use code points: rare CJK characters must not shift any later cell boundary. */
function Fragment({
  paragraph,
  start,
  end,
  query,
  hideBraces = false,
}: {
  paragraph: LibraryParagraph;
  start: number;
  end: number;
  query: string;
  hideBraces?: boolean;
}) {
  const points = Array.from(paragraph.content);
  // Keep the original code point indices for quotes, marks and later cells.
  if (hideBraces) {
    for (let i = start; i < end; i++) {
      if (points[i] === "}") points[i] = "";
    }
  }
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
  endYear = year,
  children,
  count,
  deferred,
}: {
  year: number;
  endYear?: number;
  children: ReactNode;
  count: number;
  deferred: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const years = year === endYear ? year : year + "—" + endYear;
  return (
    <>
      <button
        className="library-year-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={`公元${years}年原文与关联${count ? `，${count}条出处` : ""}${deferred ? "，待考" : ""}`}
        onClick={() => dialog.current?.showModal()}
      >
        原文与关联
        {count > 0 && <span>{count} 条出处</span>}
        {deferred && <span>待考</span>}
      </button>
      <dialog
        ref={dialog}
        className="library-year-sources"
        aria-labelledby={title}
      >
        <header>
          <h3 id={title}>公元{years}年 · 原文与关联</h3>
          <button type="button" onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </header>
        {children}
      </dialog>
    </>
  );
}

type TableProps = {
  paragraphs: LibraryParagraph[];
  headers: LibraryParagraph[];
  contexts?: Record<string, LibraryParagraph>;
  target: string;
  quote: string;
  query: string;
  renderLinks: (paragraph: LibraryParagraph) => ReactNode;
};

// Stray template delimiters after names in the selected EPUB. Never change
// the original paragraph used for source dialogs or matching.
const ministryTemplateRows = new Set([
  "qing-shigao-99ab36d27b5e-p017230",
  "qing-shigao-99ab36d27b5e-p017277",
  "qing-shigao-99ab36d27b5e-p017546",
]);

// The same official appears in both halves of the table. His biography
// (p023727–p023731) gives his name and the corresponding appointments.
const peiRows = new Set([
  "qing-shigao-99ab36d27b5e-p017350",
  "qing-shigao-99ab36d27b5e-p017364",
]);

// A note belongs to one physical column, including the year offset in lower volumes.
// Keep the cell, search offsets and source excerpt unchanged.
const liZonghanNote = {
  column: 34,
  text: "工部漢左侍郎一栏原作“李宗昉”。据《李宗瀚传》，李宗瀚道光八年任工部侍郎，十一年因父丧离任，与本表前后记载相合。此处应指李宗瀚，户部右侍郎仍是李宗昉。",
};
const heTongyunNote = {
  column: 20,
  text: "户部栏的“何彩雲”疑指何彤云。《许乃普传》写作“何彤雲”。咸丰五年、六年，兵部栏也列何彤云。两栏任期有重叠，是否兼任仍待考。",
};
const guiquanNote = {
  column: 23,
  text: "礼部满右侍郎栏写作“全桂”。据《德宗实录》卷九十五，光绪五年五月调任此职的是桂全。次年八月，他转任左侍郎，左栏也写作“桂全”。",
};
const enChengNote = {
  column: 1,
  text: "吏部尚书栏的“恩壽”应为恩承。光绪十年，刑部栏记恩承八月乙酉调离，正合本栏任命日期。卷四百四十的恩承传记他由刑部调吏部，次年入阁。",
};
const wangNote = {
  column: 34,
  text: "工部侍郎汪鸣銮，本栏写作“汪鳴鸞”。光绪二十一年的工部、吏部两栏和卷四百四十二本传都写作“汪鳴鑾”。",
};
const qingAnNote = {
  column: 31,
  text: "清安由工部调刑部，两栏都记二月甲申，年份相差一年。刑部列在光绪十五年，工部列在十六年。卷一百九十五记前任贵恒在十六年二月壬午升任左都御史，与《德宗实录》所记任免先后相合。",
};
const zhiYanNote = {
  column: 35,
  text: "本栏的“志和”疑为志颜。《德宗实录》记光绪十九年九月调工部右侍郎志颜为理藩院左侍郎，由英年代理原职。",
};
const ministryNotes = new Map<string, { column: number; text: string }[]>([
  ["qing-shigao-99ab36d27b5e-p017504", [liZonghanNote]],
  ["qing-shigao-99ab36d27b5e-p017505", [liZonghanNote]],
  ["qing-shigao-99ab36d27b5e-p017506", [liZonghanNote]],
  [
    "qing-shigao-99ab36d27b5e-p017537",
    [
      {
        column: 28,
        text: "福济的职名原作“左都御史”。他前面的花沙纳和后面的和淳都列在满左副都御史栏，同年满左都御史另列特登额、文庆。这里疑脱一个“副”字。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017543",
    [
      {
        column: 20,
        text: "户部汉右侍郎栏把“十二月乙未遷。何桂清戶部右侍郎。”连写了两遍。对照兵部同日的迁职记录，应是同一次调任。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017546",
    [
      {
        column: heTongyunNote.column,
        text: `熙麟列在户部满右侍郎栏，原文却写“左侍郎”。同年左栏另列瑞麟，后两年熙麟仍在右栏。${heTongyunNote.text}`,
      },
    ],
  ],
  ["qing-shigao-99ab36d27b5e-p017547", [heTongyunNote]],
  ["qing-shigao-99ab36d27b5e-p017548", [heTongyunNote]],
  [
    "qing-shigao-99ab36d27b5e-p017557",
    [
      {
        column: 28,
        text: "左副都御史栏写作“戴齡”和“雷以誠”。对照卷一百九十，九月丁未转任工部左侍郎的是载龄，五月辛酉转任刑部右侍郎的是雷以諴。两人本传也分别作“載齡”和“雷以諴”。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017580",
    [
      {
        column: 27,
        text: "齐承彦的职名原作“左副都御史”，但他接替的单懋谦和次年接替他的曹毓瑛都列在汉左都御史栏。这里可能多写了一个“副”字。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017583",
    [
      {
        column: 23,
        text: "这一栏仍写灵桂。上年七月，皂保已接任理藩院尚书，灵桂转任礼部尚书。次年此栏又列皂保，灵桂是否曾回任，仍待考。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017589",
    [
      {
        column: 9,
        text: "崇实去世的日期，本表记十月癸丑，卷二百零八《疆臣年表》记十月庚辰。《德宗实录》卷四十一在癸丑日记朝廷得知死讯、下旨赐恤，卒日仍待考。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017591",
    [
      {
        column: 30,
        text: "刑部汉左侍郎栏里，黄倬、冯誉骥的职名都写成了“右侍郎”。据《德宗实录》卷七十一、七十七，四月黄倬调任刑部左侍郎，七月他调往吏部，由冯誉骥接任刑部左侍郎。",
      },
      {
        column: 33,
        text: "工部满左侍郎栏的“文徵”疑为文澂。卷一百九十五记文澂在同一天调离左副都御史一职，次年本栏写作“文瀓”。",
      },
    ],
  ],
  ["qing-shigao-99ab36d27b5e-p017592", [guiquanNote]],
  ["qing-shigao-99ab36d27b5e-p017593", [guiquanNote]],
  ["qing-shigao-99ab36d27b5e-p017597", [enChengNote]],
  ["qing-shigao-99ab36d27b5e-p017598", [enChengNote]],
  ["qing-shigao-99ab36d27b5e-p017601", [{ ...wangNote, column: 36 }]],
  ["qing-shigao-99ab36d27b5e-p017602", [qingAnNote, wangNote]],
  [
    "qing-shigao-99ab36d27b5e-p017603",
    [{ ...qingAnNote, column: 35 }, wangNote],
  ],
  ["qing-shigao-99ab36d27b5e-p017604", [wangNote]],
  ["qing-shigao-99ab36d27b5e-p017605", [wangNote, zhiYanNote]],
  [
    "qing-shigao-99ab36d27b5e-p017606",
    [
      {
        column: 8,
        text: "许庚身去世，本表记十二月庚戌，卷一百七十七《军机大臣年表》记十一月。",
      },
      wangNote,
      zhiYanNote,
    ],
  ],
  ["qing-shigao-99ab36d27b5e-p017607", [wangNote]],
  [
    "qing-shigao-99ab36d27b5e-p017608",
    [
      {
        column: 16,
        text: "汪鸣銮调任吏部右侍郎，本表吏部、工部两栏均列在光绪二十一年六月。卷四百四十二本传把调任写在二十年事下。两处都记他在二十一年被革职。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017622",
    [
      {
        column: 4,
        text: "贵恒由刑部升任左都御史，本表记光绪十六年二月壬午。上卷刑部右侍郎栏也记二月壬午，却列在十五年。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017623",
    [
      { ...zhiYanNote, column: 2 },
      { ...zhiYanNote, column: 13 },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017611",
    [
      {
        column: 5,
        text: "怀塔布等六人被革职，本表记六月庚午，卷二十四《德宗本纪》记七月庚午。裕禄接掌礼部，《军机大臣年表》也记在七月，并注明是署理。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017613",
    [
      {
        column: 14,
        text: "许景澄遇害，本表记七月癸卯，卷二十四《德宗本纪》记七月壬寅，相差一天。",
      },
      {
        column: 23,
        text: "本行礼部两栏有错位。李绂藻列在满右侍郎栏末，原注明写左侍郎。对照卷一百九十六次年表，李绂藻任汉左侍郎，绵文、陆润庠分别任满、汉右侍郎。",
      },
      {
        column: 33,
        text: "英年名下的“三月辛酉卒”疑为调任之误。户部栏同日列他为左侍郎，《光绪朝上谕档》三月十八日也记英年调户部、世续接任工部左侍郎。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017618",
    [
      {
        column: 14,
        text: "锡珍从理藩院调离，记在二月癸未。上卷工部右侍郎栏在八月癸未启秀调离后才列锡珍，具体交接时间待考。",
      },
      {
        column: 15,
        text: "志和出任左都御史，本栏写十一月辛卯，上卷吏部左侍郎栏记他十一月辛巳调离。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017624",
    [
      {
        column: 30,
        text: "曾广汉被革职，本表与上卷同记六月庚午。卷二十四《德宗本纪》记七月庚午，列曾广汉与怀塔布等人同受处分。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017629",
    [
      {
        column: 1,
        text: "设立外务部的日期，表头写六月癸丑。本栏五人的任命都写六月癸卯，卷二十四《德宗本纪》也把改设外务部与五人任命记在癸卯。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017632",
    [
      {
        column: 20,
        text: "此栏记徐寿朋在光绪二十九年五月去世。《清史列传》卷六十三记在光绪二十七年九月，两书记载不同。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017633",
    [
      {
        column: 17,
        text: "理藩院尚书一栏的三条记载疑迟列一年。上年刑部已列奎俊为尚书，《德宗实录》光绪二十九年八月也记他从理藩院调任刑部。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017635",
    [
      {
        column: 31,
        text: "户部汉左侍郎栏的“张邦瑞”应为陈邦瑞。上年本栏及《光绪朝上谕档》次年正月十七日的名单都写陈邦瑞。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017637",
    [
      {
        column: 4,
        text: "本表把官制调整及各部任命记在九月乙卯。卷二十四《德宗本纪》记九月甲寅下诏更定官制。诏令与任命分开看。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017638",
    [
      {
        column: 3,
        text: "瞿鸿禨去职，卷一百七十七《军机大臣年表》记五月丁卯，卷二十四《德宗本纪》和本栏都记五月丁酉。",
      },
      {
        column: 22,
        text: "林绍年调任度支部，本栏作四月右侍郎，《军机大臣年表》作五月左侍郎。《光绪朝上谕档》三十三年四月十七日记右侍郎。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017641",
    [
      {
        column: 12,
        text: "陈璧革职、徐世昌接任，表中分记正月辛卯、庚子。卷二十五《宣统皇帝本纪》把两事合记在正月乙亥。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017643",
    [
      {
        column: 16,
        text: "左右两栏的胡维德、胡惟德是同一人。六月壬辰从右侍郎转任左侍郎，《交聘年表》作胡惟德。",
      },
      {
        column: 30,
        text: "本栏作“曾铭署”。《宣统政纪》卷四十七记，沈家本出差，奉命代理的是左丞曾鉴。次年法部栏也写作曾鉴。",
      },
    ],
  ],
  [
    "qing-shigao-99ab36d27b5e-p017645",
    [
      {
        column: 3,
        text: "严修等人的任命，表中多记九月己丑。《宣统皇帝本纪》和《宣统政纪》卷六十四记次日庚寅颁诏。严修到任前由绍英署理。",
      },
      {
        column: 8,
        text: "“溥伦农工商部上述”的“上述”应为“尚书”。《宣统皇帝本纪》记二月溥颋调任热河都统，溥伦接任尚书。",
      },
      {
        column: 9,
        text: "此处的唐绍怡、梁士贻，《宣统皇帝本纪》作唐绍仪、梁士诒。副大臣栏也写作梁士诒。",
      },
      {
        column: 10,
        text: "本栏将善耆改任理藩大臣系于四月。同表民政部栏记他闰六月调离。《宣统皇帝本纪》记四月理藩大臣是寿耆，闰六月才改任善耆。",
      },
      {
        column: 13,
        text: "表头年分格作“典礼仪院”，本栏题作“典礼院”。《宣统皇帝本纪》记六月辛卯设典礼院，李殿林任掌院学士，本栏误作李殿英。",
      },
    ],
  ],
]);

/** A lower-volume row contains up to three years but has one source and link set. */
function MinistryTable({
  paragraphs,
  contexts = {},
  headers,
  target,
  quote,
  query,
  renderLinks,
}: TableProps) {
  const heading = headers[0];
  const table = heading.table_row!;
  const lower = table.columns === 32;
  const reform = table.table_id.startsWith("qing-shigao-v196-");
  const province = /^qing-shigao-v(?:19[7-9]|20[0-8])-/.test(table.table_id);
  const diplomatic = /^qing-shigao-v21[23]$/.test(table.table_id);
  const byColumn = province || diplomatic;
  const paired = province && table.cells[0][2] === 2;
  const titles =
    table.column_labels ??
    table.cells.map((_, i) =>
      table.fragments
        .filter(([col]) => col === i)
        .map(([, a, b]) => Array.from(heading.content).slice(a, b).join(""))
        .join("")
        .trim(),
    );
  // The paged paragraph carries its links count. The layout header contains only source text.
  const visibleHeader = paragraphs.find((p) => p.id === heading.id);
  return (
    <section className="library-ministries" aria-label={table.caption}>
      <h3 id={visibleHeader ? "paragraph-" + heading.id : undefined}>
        {table.caption}
      </h3>
      {diplomatic ? (
        <p className="library-table-hint">
          {headers.length === 2 ? "按派使国分栏" : "按驻在国分栏"}
          ，只列本行有记载的国家。续行沿用同一年分，月日用原历。原表的「日」指西班牙，「和」指荷兰，「日本」另有一栏。
          {headers.length === 2 &&
            "原表的「瑞」「那」分成两段，合在一栏，指瑞典和挪威。"}
        </p>
      ) : province ? (
        (!paired || table.table_id.endsWith("-1644")) && (
          <p className="library-table-hint">
            按当年辖区和职务分栏。年份按年号对照，月日用原历。破折号表示空栏。
          </p>
        )
      ) : (
        <p className="library-table-hint">
          {reform
            ? "各部院依当年表头分列，官制变动见年号下方。"
            : lower
              ? "原表同一行并列数年。这里分年排读，同一原行共用一组出处。"
              : "依六部分组。原表未分左右的同名官职按原序并列，跨部合栏单列。"}
          年份按年号对照，月日用原历。破折号表示空栏。
        </p>
      )}
      {(province || reform) && table.calendar_note && (
        <p className="library-table-note">{table.calendar_note}</p>
      )}
      <details
        open={
          target === heading.id || (!!query && heading.content.includes(query))
        }
      >
        <summary>原表表头</summary>
        <Fragment
          paragraph={heading}
          start={0}
          end={Array.from(heading.content).length}
          query={query}
        />
      </details>
      {(byColumn || reform) && visibleHeader && renderLinks(visibleHeader)}
      {diplomatic &&
        headers.slice(1).map((second) => {
          const visible = paragraphs.find((p) => p.id === second.id);
          return (
            <div
              key={second.id}
              id={visible ? "paragraph-" + second.id : undefined}
            >
              <details
                open={
                  target === second.id ||
                  (!!query && second.content.includes(query))
                }
              >
                <summary>原表表头（续）</summary>
                <Fragment
                  paragraph={second}
                  start={0}
                  end={Array.from(second.content).length}
                  query={query}
                />
              </details>
              {visible && renderLinks(visible)}
            </div>
          );
        })}
      {paragraphs
        .filter((p) => !p.table_row!.is_header)
        .map((p) => {
          const row = p.table_row!;
          const year = row.calendar_year!;
          const needle =
            target === p.id && quote && p.content.includes(quote)
              ? quote
              : query;
          const offset =
            target === p.id && needle ? p.content.indexOf(needle) : -1;
          const focus =
            offset >= 0 ? Array.from(p.content.slice(0, offset)).length : 0;
          const anchor =
            row.fragments.find(([, , b]) => b > focus) ?? row.fragments[0];
          // Fragments are indexed by physical cell, not by its visual column.
          const indices = new Map(row.cells.map(([column], i) => [column, i]));
          const fragments = (column: number) =>
            row.fragments.filter(([i]) => i === indices.get(column));
          const starts =
            byColumn || reform
              ? [0]
              : (lower ? [0, 11, 22] : [0]).filter(
                  (col) => fragments(col).length,
                );
          const notes = ministryNotes.get(p.id);
          const hideBraces = ministryTemplateRows.has(p.id);
          const restorePei = peiRows.has(p.id) && p.content.includes("裴�度");
          // One code point for one code point. Keep p intact for source links.
          const reading = restorePei
            ? { ...p, content: p.content.replaceAll("裴�度", "裴幰度") }
            : p;
          const content = (col: number) => {
            const parts = fragments(col);
            return parts.length ? (
              parts.map((f) => (
                <span
                  key={f[1]}
                  className={
                    target === p.id && f === anchor ? "is-target" : undefined
                  }
                  id={f === anchor ? "paragraph-" + p.id : undefined}
                >
                  <Fragment
                    paragraph={reading}
                    start={f[1]}
                    end={f[2]}
                    query={restorePei ? needle.replaceAll("�", "幰") : needle}
                    hideBraces={hideBraces}
                  />
                </span>
              ))
            ) : (
              <span className="library-office-empty" aria-label="空栏">
                —
              </span>
            );
          };
          const carried = diplomatic && row.context_cells?.[0];
          const owner = carried && contexts[carried.paragraph_id];
          const end = year + starts.length - 1;
          return (
            <article key={p.id} className="library-ministry-row">
              <div className="library-office-sources library-table-original">
                <strong>
                  公元{year}
                  {year !== end && "—" + end}年
                </strong>
                <YearSources
                  year={year}
                  endYear={end}
                  count={p.related_claim_count ?? 0}
                  deferred={p.review?.disposition === "deferred"}
                >
                  <div>
                    <pre>{p.content}</pre>
                    {p.review?.disposition === "deferred" && (
                      <p>{p.review.reason}</p>
                    )}
                    {renderLinks(p)}
                  </div>
                </YearSources>
              </div>
              {restorePei && (
                <p className="library-table-note">
                  “裴幰度”的“幰”字据本书《裴幰度传》补。底本缺字，见“原文与关联”。
                </p>
              )}
              {hideBraces && (
                <p className="library-table-note">
                  本行人名后的残留花括号已略去，可在“原文与关联”中核对原貌。
                </p>
              )}
              {row.calendar_note && (
                <p className="library-table-note">{row.calendar_note}</p>
              )}
              {starts.map((base, order) => {
                const groups: Record<string, number[]> = {};
                for (const [col, span] of row.cells) {
                  if (
                    col <= base ||
                    col > base + (lower ? 9 : table.columns - 1)
                  )
                    continue;
                  if (diplomatic && !fragments(col).length) continue;
                  const dept = byColumn
                    ? String(col)
                    : reform
                      ? (titles[col].match(/^.+?[部院]/)?.[0] ?? titles[col])
                      : span > 1
                        ? "原表合栏"
                        : titles[col].slice(0, lower ? 3 : 2);
                  (groups[dept] ??= []).push(col);
                }
                return (
                  <section key={base}>
                    <h4>
                      {carried && owner ? (
                        <>
                          <Fragment
                            paragraph={owner}
                            start={carried.start}
                            end={carried.end}
                            query={query}
                          />
                          （续）
                        </>
                      ) : paired ? (
                        <Fragment
                          paragraph={heading}
                          start={0}
                          end={Array.from(titles[0]).length}
                          query={query}
                        />
                      ) : reform && row.row_index === 1 ? (
                        titles[0].split("，")[0]
                      ) : (
                        content(base)
                      )}
                      {lower && <small>公元{year + order}年</small>}
                    </h4>
                    {reform &&
                      row.row_index === 1 &&
                      titles[0].includes("，") && (
                        <p className="mb-3 text-base leading-8">
                          <Fragment
                            paragraph={heading}
                            start={
                              Array.from(titles[0].split("，")[0]).length + 1
                            }
                            end={Array.from(titles[0]).length}
                            query={query}
                          />
                        </p>
                      )}
                    <div className="library-office-grid">
                      {Object.entries(groups).map(([dept, cols]) =>
                        byColumn ? (
                          <section key={dept}>
                            <h5>{titles[cols[0]]}</h5>
                            <div className="px-3 py-2 whitespace-pre-wrap leading-8">
                              {content(cols[0])}
                            </div>
                          </section>
                        ) : (
                          <section key={dept}>
                            <h5>{dept}</h5>
                            <dl>
                              {cols.map((col) => {
                                const span = row.cells[indices.get(col)!][1];
                                return (
                                  <div key={col}>
                                    <dt>
                                      {span > 1
                                        ? titles
                                            .slice(col, col + span)
                                            .join("、")
                                        : titles[col].slice(dept.length)}
                                    </dt>
                                    <dd>{content(col)}</dd>
                                  </div>
                                );
                              })}
                            </dl>
                            {notes?.map(({ column, text }) =>
                              cols.includes(column) ? (
                                <p key={column} className="library-table-note">
                                  {text}
                                </p>
                              ) : null,
                            )}
                          </section>
                        ),
                      )}
                    </div>
                  </section>
                );
              })}
            </article>
          );
        })}
    </section>
  );
}

function successionTable(id: string) {
  return /^qing-shigao-v(?:16[7-9]|17[0-3]|209|21[01])$/.test(id);
}

// A paragraph may end one cell and start another. Only join by the EPUB
// coordinates, never by a presumed family relationship between neighbours.
function LineageTable({
  paragraphs,
  headers,
  contexts = {},
  target,
  quote,
  query,
  renderLinks,
}: TableProps) {
  const layout = paragraphs[0].table_row!;
  const princess = layout.table_id === "qing-shigao-v166";
  const succession = successionTable(layout.table_id);
  const header = headers[0];
  const visible = new Set(paragraphs.map((p) => p.id));
  const groups = new Map<number, LibraryParagraph[]>();
  for (const p of paragraphs) {
    if (p.table_row!.is_header) continue;
    const i = p.table_row!.row_index;
    groups.set(i, [...(groups.get(i) || []), p]);
  }
  return (
    <section className="library-lineage" aria-label={layout.caption}>
      <h3>{layout.caption}</h3>
      {header ? (
        <details className="lineage-heading" open={header.id === target}>
          <summary
            id={visible.has(header.id) ? "paragraph-" + header.id : undefined}
          >
            {princess
              ? "查看公主表原栏名"
              : succession && layout.table_id !== "qing-shigao-v167"
                ? "查看原表承袭栏"
                : "查看原表世次栏"}
          </summary>
          <pre>{header.content}</pre>
        </details>
      ) : (
        <p className="library-table-note">
          原表从皇子起列，未标世次。这里按原表栏位编号，皇子为第一世。
        </p>
      )}
      {[...groups].map(([row, parts]) => {
        type Piece = {
          p: LibraryParagraph;
          start: number;
          end: number;
          carried: boolean;
        };
        const columns = new Map<number, Piece[]>();
        function add(
          column: number,
          p: LibraryParagraph,
          start: number,
          end: number,
          carried: boolean,
        ) {
          const items = columns.get(column) || [];
          if (!items.some((item) => p.id === item.p.id && item.start === start))
            items.push({ p, start, end, carried });
          columns.set(column, items);
        }
        for (const p of parts) {
          const r = p.table_row!;
          for (const [cell, start, end] of r.fragments)
            add(r.cells[cell][0], p, start, end, false);
          for (const context of r.context_cells || []) {
            const owner = contexts[context.paragraph_id];
            if (owner && (succession || !visible.has(owner.id)))
              add(context.column, owner, context.start, context.end, true);
          }
        }
        const count = parts.reduce(
          (total, p) => total + (p.related_claim_count || 0),
          0,
        );
        return (
          <article key={row}>
            <dl>
              {[...columns]
                .sort(([a], [b]) => a - b)
                .map(([column, pieces]) => {
                  const label = layout.column_labels![column];
                  const title = succession
                    ? label
                    : princess
                      ? ["世系", "生母", "名字", "封号", "下嫁", "生卒", "额驸事略", "附载"][column]
                      : /^\d+$/.test(label)
                        ? "第 " + label + " 世"
                        : label + " 栏";
                  return (
                    <div key={column} data-column={column}>
                      <dt>{title}</dt>
                      <dd>
                        {pieces
                          .sort(
                            (a, b) =>
                              a.p.id.localeCompare(b.p.id) || a.start - b.start,
                          )
                          .map(({ p, start, end, carried }) => {
                            const needle =
                              target === p.id &&
                              quote &&
                              p.content.includes(quote)
                                ? quote
                                : query;
                            const found = needle
                              ? p.content.indexOf(needle)
                              : -1;
                            const offset =
                              found < 0
                                ? 0
                                : Array.from(p.content.slice(0, found)).length;
                            const focus =
                              p.table_row!.fragments.find(
                                ([, , right]) => right > offset,
                              ) || p.table_row!.fragments[0];
                            const spans = p.table_row!.note_spans || [];
                            const cuts = [
                              start,
                              ...new Set(
                                spans
                                  .flat()
                                  .filter((i) => start < i && i < end),
                              ),
                              end,
                            ];
                            return (
                              <span
                                key={p.id + "-" + start}
                                id={
                                  !carried && focus[1] === start
                                    ? "paragraph-" + p.id
                                    : undefined
                                }
                                className={
                                  "library-table-fragment" +
                                  (target === p.id ? " is-target" : "")
                                }
                                data-source={p.id}
                                data-start={start}
                                data-context={carried || undefined}
                              >
                                {carried && (
                                  <small>{visible.has(p.id) ? "承上" : "邻页"}</small>
                                )}
                                {cuts.slice(1).map((right, i) => {
                                  const Tag = (princess && column !== 0 && column !== 2) || spans.some(
                                    ([a, b]) => a <= cuts[i] && right <= b,
                                  )
                                    ? "span"
                                    : "strong";
                                  return (
                                    <Tag key={right}>
                                      <Fragment
                                        paragraph={p}
                                        start={cuts[i]}
                                        end={right}
                                        query={needle}
                                      />
                                    </Tag>
                                  );
                                })}
                              </span>
                            );
                          })}
                      </dd>
                    </div>
                  );
                })}
            </dl>
            {parts.map((p) =>
              p.table_row?.calendar_note ? (
                <p className="lineage-note" key={p.id} data-note-for={p.id}>
                  <span>校读</span>
                  {p.table_row.calendar_note}
                </p>
              ) : null,
            )}
            <details>
              <summary>
                原文与关联{count > 0 && "（" + count + " 条出处）"}
                {parts.some((p) => p.review?.disposition === "deferred") &&
                  " · 待考"}
              </summary>
              {parts.map((p) => (
                <div key={p.id}>
                  <pre data-original={p.id}>{p.content}</pre>
                  {p.review?.disposition === "deferred" && (
                    <p>{p.review.reason}</p>
                  )}
                  {renderLinks(p)}
                </div>
              ))}
            </details>
          </article>
        );
      })}
    </section>
  );
}

export function LibraryTable(props: TableProps) {
  const {
    paragraphs,
    headers,
    contexts = {},
    target,
    quote,
    query,
    renderLinks,
  } = props;
  const table = paragraphs[0].table_row!;
  if (
    (((table.table_id === "qing-shigao-v166" || successionTable(table.table_id)) &&
        headers.length === 1) ||
      (/^qing-shigao-v16[1-3]-/.test(table.table_id) && headers.length === 1) ||
      (/^qing-shigao-v16[45]-/.test(table.table_id) && headers.length === 0)) &&
    table.column_labels
  )
    return <LineageTable {...props} />;
  if (
    (/^qing-shigao-v(?:17[89]|18[0-9]|19[0-5]|196-19[01]\d|(?:19[7-9]|20[0-8])-\d{4})$/.test(
      table.table_id,
    ) &&
      headers.length === 1) ||
    (table.table_id === "qing-shigao-v212" && headers.length === 1) ||
    (table.table_id === "qing-shigao-v213" && headers.length === 2)
  )
    return <MinistryTable {...props} />;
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
            className={
              at === 0 && (!council || colspan === 1)
                ? "library-table-first"
                : undefined
            }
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
        const deferred = parts.some(
          (p) => p.review?.disposition === "deferred",
        );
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
                count={parts.reduce(
                  (n, p) => n + (p.related_claim_count ?? 0),
                  0,
                )}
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
            minWidth: council
              ? "35rem"
              : qingOffices
                ? "48rem"
                : table.columns > 2
                  ? `${table.columns * 10}rem`
                  : "100%",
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
