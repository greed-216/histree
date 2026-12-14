"""Build display-only Qing titles and checked office tables from the selected EPUB."""
import argparse
import gzip
import json
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from build_shiji_layout_loader import load_layout_builder

M = load_layout_builder()
ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / 'resources/derived/history-library/qing-shigao/index.json'
OUTPUT = ROOT / 'apps/api/src/data/qing-shigao-reading-layout.json'
DIVISIONS = [('benji','本纪','本紀',1,25), ('zhi','志','志',26,160),
             ('biao','表','表',161,213), ('liezhuan','列传','列傳',214,529)]
# 教育部《重編國語辭典修訂本》附錄「中國歷代年號索引表」清
REFERENCE = 'https://dict.revised.moe.edu.tw/appendix.jsp?ID=23&page=6&ver=4'
ERAS = [('崇德',1636),('順治',1644),('康熙',1662),('雍正',1723),('乾隆',1736),
        ('嘉慶',1796),('道光',1821),('咸豐',1851),('同治',1862),('光緒',1875),('宣統',1909)]
# Preserve literal forms. A discrepancy outside these three reviewed cells must fail generation.
VARIANTS = {1829:'道光九月己丑', 1873:'同治十二年癸丑', 1896:'光緒二十二年丙辰'}


def numeral(n):
    digits = '〇一二三四五六七八九'
    hundreds, rest = divmod(n, 100)
    tens, ones = divmod(rest, 10)
    return ((digits[hundreds] + '百' if hundreds else '') +
            (('' if tens == 1 else digits[tens]) + '十' if tens else '') +
            (digits[ones] if ones else ''))


def cycle_for(year):
    return '甲乙丙丁戊己庚辛壬癸'[(year-4) % 10] + '子丑寅卯辰巳午未申酉戌亥'[(year-4) % 12]


def calendar(year, original, variants=VARIANTS):
    era, start = next(pair for pair in reversed(ERAS) if pair[1] <= year)
    cycle = cycle_for(year)
    expected = era + ('元' if year == start else numeral(year-start+1)) + '年' + cycle
    if year in variants:
        assert original == variants[year]
        return dict(calendar_year=year, calendar_note=(
            '原表作「道光九月己丑」，依前后年次及干支，疑为道光九年。' if year == 1829 else
            f'原表作「{original}」，按年号推算干支应为{cycle}。'))
    # 乾隆五十八年把干支写进了年栏的小注。
    assert original.replace('〈','').startswith(expected), (year, expected, original)
    return dict(calendar_year=year)


def chapters(sections, contents):
    assert [s['volume_candidate'] for s in sections] == [None, *range(1,530), None]
    assert sorted(contents) == list(range(1,530))
    yield dict(section_id=sections[0]['id'], volume=None, title='卷前目录', division='')
    for key, _, label, first, last in DIVISIONS:
        for v in range(first, last+1):
            prefix = label + numeral(v-first+1)
            title = contents[v]
            assert title.startswith(prefix), (v, title)
            subject = title[len(prefix):]
            # 卷172、173的卷首题五上、五下，保留目录与卷首两种题法。
            if v in (172,173):
                subject += '（卷首题五' + ('上' if v == 172 else '下') + '）'
            if len(subject) > 32:
                subject = subject[:32] + '…'
            yield dict(section_id=sections[v]['id'], volume=v,
                       title=prefix + ' · ' + subject, division=key)
    yield dict(section_id=sections[-1]['id'], volume=None, title='附录', division='appendix')


def council_rows(v, rows, ps, grid, positions, text, sections, tables, paragraphs, first, last):
    """A year spans two cells, followed by entries with a blank first cell."""
    tid = f'qing-shigao-v{v}'
    assert len(ps) == len(rows) == len(grid)
    tables[tid] = dict(id=tid, section_id=sections[v]['id'], columns=2, rows=grid,
                       caption=f'军机大臣年表{"一" if v == 176 else "二"} · {first}—{last}年',
                       column_labels=['年分', '军机大臣及记事'], header_paragraph_ids=[])
    year, count = first - 1, 0
    for i, (p, r, cells) in enumerate(zip(ps, rows, grid)):
        loc = p['locator']
        original = text[loc['char_start']:loc['char_end']]
        assert p['section_id'] == sections[v]['id'] and loc['element_paths'] == r['element_paths']
        assert original == r['text'] and M.sha(original.encode()) == loc['raw_excerpt_sha256']
        frag, = r['cell_fragments']
        assert (frag['start'], frag['end']) == (0, len(original))
        if cells == [[0, 2, 1, False]]:
            assert year < first or count
            year, count, col = year + 1, 0, 0
            era, start = next(pair for pair in reversed(ERAS) if pair[1] <= year)
            label = ('元' if year == start else numeral(year-start+1)) + '年'
            cycle = cycle_for(year)
            expected = (era if year in (start, first) else '') + label + cycle
            assert ''.join(original.split('〈')[0].split()) == expected, (p['id'], expected, original)
            # Treat the year as a row heading while keeping its original colspan.
            cells[0][3] = True
        else:
            assert year >= first and cells == [[0, 1, 1, False], [1, 1, 1, False]]
            count, col = count + 1, 1
        assert tuple(positions[frag['path']]) == (i, col)
        entry = dict(content_sha256=loc['raw_excerpt_sha256'], table_id=tid,
                     row_index=i, fragments=[[col, 0, len(original)]], calendar_year=year)
        if col:
            entry['calendar_note'] = era + label + ' · ' + cycle
        paragraphs[p['id']] = entry
    assert year == last and count


# Each reign has two parallel volumes. The second repeats the year and nine
# office columns three times per physical row, separated by blank cells.
MINISTRIES = [(1644,1661),(1662,1722),(1723,1735),(1736,1795),(1796,1820),
              (1821,1850),(1851,1861),(1862,1874),(1875,1900)]
MINISTRY_VARIANTS = {(181,1692):'康熙三十一年任申',(185,1760):'乾隆二十五年庚寅',
                      (185,1763):'乾隆二十八年辛未',(185,1791):'乾隆五十六年戊申',
                      (185,1792):'乾隆五十七年己酉'}


def ministry_rows(v, rows, ps, grid, positions, text, sections, tables, paragraphs, first, last):
    tid = f'qing-shigao-v{v}'
    lower = v % 2
    width = 32 if lower else 37
    starts = [0,11,22] if lower else [0]
    assert len(rows) == len(ps) == len(grid)
    caption = '部院大臣年表' + numeral((v-178)//2+1) + ('下' if lower else '上')
    tables[tid] = dict(id=tid, section_id=sections[v]['id'], columns=width, rows=grid,
                       caption=f'{caption} · {first}—{last}年', header_paragraph_ids=[ps[0]['id']])
    year = first
    for i,(p,r) in enumerate(zip(ps,rows)):
        loc = p['locator']
        original = text[loc['char_start']:loc['char_end']]
        assert original == r['text'] and loc['element_paths'] == r['element_paths']
        assert M.sha(original.encode()) == loc['raw_excerpt_sha256']
        assert p['section_id'] == sections[v]['id']
        spans = [[j,1,1] for j in range(width)]
        if v == 178 and i == 7:
            spans[28:30] = [[28,2,1]]
        assert [c[:3] for c in grid[i]] == spans
        cells, fragments, covered = [''] * width, [], set()
        for f in r['cell_fragments']:
            ri,ci = positions[f['path']]
            assert ri == i
            col = grid[i][ci][0]
            a,b = f['start'],f['end']
            cells[col] += original[a:b].strip()
            fragments.append([ci,a,b])
            covered.update(range(a,b))
        assert all(ch.isspace() or k in covered for k,ch in enumerate(original))
        entry = dict(content_sha256=loc['raw_excerpt_sha256'], table_id=tid,
                     row_index=i, fragments=fragments)
        paragraphs[p['id']] = entry
        if lower:
            assert cells[10] == cells[21] == ''
        if not i:
            if lower:
                heads = ['','理藩院尚書','理藩院侍郎','理藩院侍郎',
                         '都察院滿左都御史','都察院漢左都御史',
                         '都察院滿左副都御史','都察院滿左副都御史',
                         '都察院漢左副都御史','都察院漢左副都御史']
                if v == 179:
                    heads[4:7] = ['都察院承政、滿左都御史','都察院承政、漢左都御史','都察院參政、滿左副都御史']
                assert cells == heads + [''] + heads + [''] + heads, (v,cells)
            else:
                offices = '吏戶禮兵刑工'
                assert cells == [''] + [dept+'部'+kind+'尚書' for dept in offices for kind in '滿漢'] + [
                    dept+'部'+kind+('' if v==178 else side)+'侍郎'
                    for dept in offices for side in '左右' for kind in '滿漢']
            continue
        entry['calendar_year'] = year
        notes = []
        for col in starts:
            if year > last:
                assert i == len(rows)-1 and col and not any(cells[col:])
                break
            original_year = cells[col]
            variant = MINISTRY_VARIANTS.get((v,year))
            if variant:
                assert original_year == variant
                notes.append(f'原表作「{variant}」，按年号推算干支应为{cycle_for(year)}。')
            else:
                calendar(year,original_year,variants={})
            year += 1
        if notes:
            entry['calendar_note'] = ''.join(notes)
    assert year == last+1


def reform_rows(rows, ps, grid, positions, text, section, tables, paragraphs):
    '''The seven headings in vol. 196 each span their first data row.'''
    assert len(rows) == len(ps) == len(grid) == 18
    # The EPUB pads all rows to 60 columns. Retain blanks inside each era's offices.
    for start, first, count, width in [(0,1901,2,51), (3,1903,2,54), (6,1905,1,60),
                                       (8,1906,3,39), (12,1909,1,39),
                                       (14,1910,1,40), (16,1911,1,24)]:
        tid = f'qing-shigao-v196-{first}'
        last = first + count - 1
        period = str(first) if count == 1 else f'{first}—{last}'
        view = []
        for i in range(count+1):
            idx = start+i
            p, r = ps[idx], rows[idx]
            loc = p['locator']
            original = text[loc['char_start']:loc['char_end']]
            assert original == r['text'] and loc['element_paths'] == r['element_paths']
            assert M.sha(original.encode()) == loc['raw_excerpt_sha256']
            assert p['section_id'] == section['id']
            offset = int(i == 1)
            assert [c[:3] for c in grid[idx]] == [
                [j,1,2 if i == j == 0 else 1] for j in range(offset,60)]
            view.append(grid[idx][:width-offset])
            fragments, covered = [], set()
            cells = [''] * width
            for f in r['cell_fragments']:
                ri, ci = positions[f['path']]
                assert ri == idx and ci + offset < width
                a, b = f['start'], f['end']
                cells[ci+offset] += original[a:b].strip()
                fragments.append([ci,a,b])
                covered.update(range(a,b))
            assert all(ch.isspace() or k in covered for k,ch in enumerate(original))
            entry = dict(content_sha256=loc['raw_excerpt_sha256'], table_id=tid,
                         row_index=i, fragments=fragments)
            paragraphs[p['id']] = entry
            if i != 1:
                calendar(first+max(i-1,0), cells[0].split('，')[0], variants={})
            if i:
                entry['calendar_year'] = first+i-1
                continue
            labels = cells.copy()
            if first == 1903:
                assert labels[33] == labels[35] == '禮部漢右侍郎'
                labels[33] = '禮部漢左侍郎'
                entry['calendar_note'] = '礼部两栏都写作汉右侍郎。李绂藻所在的一栏，参照前后的官职次序和光绪三十一年表头，按汉左侍郎排读。'
            elif first == 1905:
                assert labels[56:] == ['都察院滿左都御史']*2 + ['都察院漢左都御史']*2
                labels[56:] = [s.replace('左都','左副都') for s in labels[56:]]
                entry['calendar_note'] = '末四栏原题左都御史。依据本行台布任左副都御史的小注和上年四栏的任职者，补“副”字。'
            elif first == 1906:
                assert labels[3:5] == ['外務部尚書','民政部尚書'] and not labels[-1]
                labels[4:] = ['吏部尚書', *labels[4:-1]]
                entry['calendar_note'] = '原表漏列吏部尚书。依据鹿传霖任吏部尚书、徐世昌任民政部尚书的小注和宣统元年表头，在外务部与民政部之间补入此栏。'
            assert all(labels)
            tables[tid] = dict(id=tid, section_id=section['id'], columns=width, rows=view,
                               caption=f'部院大臣年表十 · {period}年', column_labels=labels,
                               header_paragraph_ids=[p['id']])


# In the first governor and governor-general tables every year has its own
# heading. Later volumes repeat the heading at the start of a reign.
PROVINCES = [(v, *([(1644,1735),(1736,1795),(1796,1850),(1851,1911)][(v-197)%4]
                    if v != 205 else (1662,1735))) for v in range(197,209)]
PROVINCE_VARIANTS = {
    (197,1668): '康熙七月戊申',
    (200,1874): '同治十三年丙戌',
    (204,1889): '光緒十五年乙丑',
    (206,1781): '乾隆四十六月辛丑',
    (207,1798): '嘉慶三年戊子',
}


QIANLONG_NOTES = {
    1736: '闽浙栏分列两省，郝玉麟专管福建，嵇曾筠任浙江总督。程元章的任免原排在刘勷名后，《高宗本纪》明记二月辛卯任漕运总督。总漕栏「補熙補」的前两字是人名，末字指正式补任。',
    1737: '庆复由两江调云南，两江栏和《高宗本纪》都记闰九月丁卯，云贵栏少一「闰」字。云南、贵州此时由两人分管。',
    1738: '总漕栏漏记了查克丹。《高宗本纪》记上年十二月查克丹接替补熙，本年七月丁卯转左都御史，托时接掌漕运。本表写作七月丙寅。',
    1741: '那苏图由湖广调两江，湖广栏作八月己丑，两江栏和《高宗本纪》均作己酉。直隶河道总督本年裁撤，河务交直隶总督高斌兼管。',
    1742: '完颜伟与白钟山互调。河东栏「十二與辛亥」的「與」字，依江南栏和《高宗本纪》读作「月」。',
    1743: '本表把尹继善列在德沛二月奉召之后。《高宗本纪》正月丙申已记尹继善署理两江总督。',
    1745: '直隶栏沿列史贻直。《高宗本纪》记正月高斌回任直隶总督，五月改任吏部尚书，那苏图接管直隶。',
    1746: '顾琮由漕运转署江南河务，刘统勋暂代漕运。两栏都记闰三月己亥，《高宗本纪》作庚子。九月顾琮回任漕运总督。',
    1747: '贵州总督裁撤，恢复设置云贵总督，由张允随出任。黄廷桂暂代的职务，年表作川陕总督，《高宗本纪》作陕甘总督。',
    1748: '川陕分设后，本栏仍合列两地任命。年分栏作「陕西」，同年任命与《高宗本纪》均作「陕甘」。尹继善管陕甘，策楞管四川。',
    1749: '直隶栏「那蘇圖七月辛亥」缺少事由。《高宗本纪》记那苏图当日去世，次日任命方观承，由陈大受暂代。直隶河道总督已在三月裁撤，此后由直隶总督兼管河务。',
    1751: '黄廷桂和尹继善互换辖区。尹继善到任前，高斌暂时兼管两江。川陕栏的策楞仍管四川。',
    1753: '正月黄廷桂、尹继善分别署理四川、陕甘。九月尹继善转任江南河道总督，永常接管陕甘。两次任命都在川陕栏内。',
    1754: '川陕栏写刘统勋署理陕甘总督。《军机大臣年表》和《高宗本纪》记他奉命前往西安，与永常共同办理陕甘总督事务。',
    1756: '富勒赫十月奉召。《高宗本纪》先记爱必达受命、刘统勋暂代。《庄有恭传》说庄有恭获准回乡治丧，随后奉命到淮安署理江南河道总督。表中省去了「署」字。',
    1757: '爱必达任云贵总督，表中「甲子」接在七月辛酉之后。江苏巡抚栏作六月甲子，《高宗本纪》作六月癸亥。两广栏还记李侍尧在鹤年到任前暂代，本纪另有十二月的署任。',
    1759: '黄廷桂去世，表作正月乙亥，大学士表和本纪都作己亥。七月开泰改任川陕总督、杨应琚改任甘肃总督，表作乙亥，本纪作丁丑。',
    1760: '上年分设的甘肃总督改回陕甘总督，由杨应琚担任。开泰改任四川总督，不再兼管陕西。',
    1761: '四月壬辰任命吴达善为云贵总督。《高宗本纪》还记次日命刘藻暂代。',
    1763: '川陕栏记四川总督时，从开泰直接写到阿尔泰。《高宗本纪》记六月戊戌先任命鄂弼，壬寅鄂弼去世，才任命阿尔泰，本纪写作「阿勒泰」。湖广栏记陈宏谋署理，本纪的「兼署之」紧跟在湖北巡抚之后，所指待考。',
    1764: '阿尔泰回任四川总督，表作六月丙午，《高宗本纪》作六月丁未。六月甲辰苏昌、李侍尧、吴达善、刘藻分别接管闽浙、两广、湖广和云贵。',
    1765: '李侍尧遇丧，杨廷璋奉命署理两广总督。《高宗本纪》还记明山暂代。',
    1768: '明瑞战死，本表和本纪作二月丙戌，部院表作三月丙戌。川陕栏「十二月甲」缺一字，湖广栏定长去世作甲子，本纪作乙丑。',
    1769: '嵇璜降职列在河东栏。本传记他上年九月已任工部尚书，此次因先前管理河务时未考察属员而受处分。总漕栏的黄登贤先署理，十一月正式接任。',
    1771: '富明安从闽浙调湖广，表作五月辛卯，本纪作辛丑。川陕栏合写两处总督。文绶九月任四川总督，十月吴达善去世后转任陕甘总督。',
    1772: '海明五月任湖广总督，六月甲申调陕甘，丙戌回任湖广，辛卯去世。川陕栏文绶「十二月丁革」缺一字，本纪作丁亥。陈辉祖兼署湖广，表作十二月丁亥，本纪作十一月己酉。',
    1773: '云贵栏沿列彰宝。他先前署理云贵总督，本纪记本年十二月癸巳正式任命。',
    1774: '云贵栏的「圖恩德」，本纪、贵州巡抚栏和本传都写作「圖思德」。他从贵州巡抚任上调去署理云贵总督。姚立德此前署理河东河务，本年正月正式接任。',
    1775: '云贵栏「圖恩德」同上年，依本纪和本传读作图思德。',
    1776: '江南河道栏记吴嗣爵三月癸未去世，与本传和部院表不合。本纪记当天任命萨载。吴嗣爵四月改任吏部右侍郎，次年退休，乾隆四十四年才去世。阿思哈正月署理漕运，四月实授，十月因病卸任。',
    1777: '「圖恩德」即图思德。李侍尧接管云贵，图思德回任贵州巡抚。杨景素接管两广，本纪的「兩度」可据本表读作「兩廣」。',
    1779: '湖广栏的「圖恩德」即图思德。河东栏姚立德被革职、袁守侗接任，表只写戊寅，本纪记在四月。十二月袁守侗转任直隶总督，陈辉祖接管河东。',
    1780: '李奉翰和陈辉祖调换两河职务，两栏均作二月丙午，本纪作二月丙辰。八月陈辉祖暂代两江总督，李奉翰又署理江南河务，国泰兼署河东。',
    1781: '勒尔谨去职后，李侍尧奉命管理陕甘总督事务。本纪还记他到任之前由阿桂兼管。',
    1784: '李侍尧去职，表作五月己卯。本纪记庚辰李侍尧去职、福康安接任陕甘总督，军机表则把福康安的任命记在戊辰。三处日期各存原文。',
    1786: '富纲六月从云贵调闽浙，十月又调回云贵。十月的调任，表作辛亥，本纪作辛丑。九月戊子永保署陕甘，本纪同日另记他出任塔尔巴哈台参赞大臣。',
    1787: '两江栏「麟書」依本纪、安徽巡抚栏和本传读作书麟。常青与李侍尧互调，表作正月己卯，本纪作丁丑。常青仍留福建，舒常先署湖广再补任。',
    1788: '两江栏「麟書」即书麟。福康安十月因李侍尧患病署理闽浙，十一月李侍尧去世后才正式接任。',
    1789: '两江栏「麟書」即书麟。李世杰病中由孙士毅暂代四川总督，本纪到次年四月才记孙士毅正式接任。',
    1790: '两江栏「麟書」即书麟。五月书麟被革职，福崧暂代。六月孙士毅调任两江，表作辛亥，本纪作壬子。',
    1791: '书麟从山西巡抚任上回任两江总督。此前乾隆五十二年至五十五年两江栏倒写作「麟書」，两次任职见《书麟传》。',
    1793: '福康安调任四川、长麟接管两广，表作八月庚午，浙江巡抚栏同。本纪把这次调动记作辛未。',
    1794: '总漕栏仍列管干贞。本纪记他正月因病卸任，书麟兼署。本传说他因病请假，病愈后继续任职。',
    1795: '勒保调往何处，表和本传都作云贵，本纪作四川。闽浙栏「十月甲申革」指长麟，本纪记他因包庇伍拉纳、浦霖被革职，魁伦接替署理。'
}


JIAQING_NOTES = {
    1796: '孙士毅卒于军中，本表记六月癸卯，本传也记六月。《大学士年表》和《仁宗本纪》则记七月辛亥。两广栏虽仍列长麟，乾隆六十年十月本纪已记他被革职。',
    1797: '李奉翰从河东调任两江，《仁宗本纪》和本表都记九月甲申，本传作正月。康基田先接管河东，十二月转管江南河务。',
    1798: '梁肯堂从直隶调回京，《部院大臣年表》作刑部尚书，《仁宗本纪》作兵部尚书。河东栏本年即记吴璥署理，本传记在嘉庆四年。',
    1799: '勒保去职、魁伦接管四川，本表作七月癸酉，《仁宗本纪》作壬申。闽浙栏未列书麟，本纪三月另有任命。',
    1800: '《仁宗本纪》记胡季堂去世后，姜晟调直隶、书麟调湖广、琅玕调云贵。三栏都作九月戊戌，《仁宗本纪》作十月戊辰。',
    1801: '直隶栏六月记姜晟革职、熊枚署理，九月记陈大文接任。《仁宗本纪》六月已记陈大文奉命署理。',
    1802: '颜检四月先署理直隶，九月才正式就任。署理之日表作甲辰，本纪作戊申。两广栏的长麟因母亲年老留京，未去赴任。「瑚圖禮」在本纪中写作「瑚圖理」。',
    1803: '瑚图礼结束署理，回任广东巡抚。倭什布由山东巡抚升任两广总督。两江栏的费淳调任兵部尚书，陈大文接任两江总督。',
    1804: '倭什布调陕甘、那彦成调两广，表分记十一月和十二月己酉，《仁宗本纪》同记十一月戊申。河东栏「李特亨」据本传和本纪读作李亨特。',
    1805: '吴熊光六月由湖广调直隶，十月再调两广。裘行简署理直隶总督。河东栏「李特亨」即李亨特。',
    1806: '温承惠先在福建兼署闽浙总督，十月转署直隶。江南河道改由戴均元主管，徐端任副总河。河东栏「李特亨」即李亨特。',
    1807: '温承惠上年十月开始署理直隶，本年九月正式获任。陕甘栏「蔡廷衡護」指暂代总督事务。',
    1808: '永保获任两广总督，赴任途中去世。吴璥六月从河东调任刑部尚书，十二月再接管江南河道。',
    1809: '松筠先任陕甘，后调两江。本表作六月丙午、十二月壬辰，本纪作六月丁未、十一月壬辰。陕甘栏的和宁后来改名和瑛。长龄革职，表记在本年，本传记在上年。',
    1810: '方维甸回乡奉养母亲，汪志伊接管闽浙，马慧裕接管湖广。本表记九月壬戌，本纪记己未。河东栏「李特亨」即再次获任的李亨特。',
    1811: '百龄正月离开两广，六月出任两江总督。《部院大臣年表》还记他在这期间先后担任刑部尚书、左都御史。河东栏「李特亨」即李亨特。',
    1812: '许兆椿调离漕运，表记八月丙寅。阮元接任，《仁宗本纪》和部院表都作甲寅。黎世序最初署理江南河道总督。河东栏「李特亨」即李亨特。',
    1813: '直隶栏两次写「章煦署」，分别接在温承惠奉差、那彦成获任之后，未说明其间是否离任。河东栏「李特亨」在《河渠志》中写作李亨特。',
    1814: '桂芳获任漕运总督，尚有前往广西查案的差事，途中在武昌病逝。李奕畴从浙江巡抚任上接管漕运。',
    1815: '河东栏「憂」据本传指李鸿宾的母亲去世。李逢亨兼任河东河道总督，与前任河督李亨特是两个人。',
    1816: '那彦成革职，直隶栏作六月壬戌，《仁宗本纪》作戊寅。百龄十月请病假，松筠署理两江。十一月百龄去世，孙玉庭从湖广调任两江。',
    1817: '汪志伊三月因病卸任闽浙总督，本纪五月另记他因李赓芸案被革职。九月常明去世，蒋攸铦调四川，阮元调两广，庆保接管湖广。',
    1819: '李鸿宾先任漕运总督，再接替叶观潮管河东。十月表作「降」，本传记他被革职后获给郎中衔，叶观潮复任。漕运栏「成寧」在《宣宗本纪》中作成龄。',
    1820: '庆保四月由湖广调云贵，十二月再调闽浙。董教增因病卸任，表记十二月，本传记道光元年才获准回乡。漕运栏「成寧」即本纪中的成龄。',
}


DAOGUANG_NOTES = {
    1821: '陕甘栏长龄入觐时由朱勋署理。漕运栏的成寧在《宣宗本纪》中写作成龄。严烺署理河务，表作癸巳，本纪作己未。',
    1822: '那彦成八月开始署理直隶，十月才正式受任。方受畴病免，表记壬子，本纪记丁未。史致光进京，表记丁未，本纪记癸卯。',
    1823: '颜检和陈若霖先后回京。《部院大臣年表》在下一年才记陈若霖调入工部。',
    1824: '「十二與戊辰」参照《宣宗本纪》可读作十二月戊辰。严烺调管江南河务，张井署理河东。',
    1825: '长龄从云贵调往陕甘，不久又署理伊犁将军。韩克均兼署云贵一事，本纪在上年已有记载。',
    1826: '李鸿宾转任两广总督。漕运栏在一年内列出五个人，分别记载交接和署理。赵慎畛去世，表记丁酉，本纪记戊戌。',
    1827: '琦善回京，表记五月丙戌，本纪记癸未免职。屠之申暂署直隶。严烺正式接任河东河道总督。',
    1828: '本年各栏只列人名。对照《宣宗本纪》，杨遇春这一年由署理转为正式出任陕甘总督。',
    1829: '「署松筠署」疑多写了一个「署」字。屠之申降职，表记己卯，本纪记壬午。那彦成回任直隶。',
    1830: '蒋攸铦请病假后，陶澍先署理两江，后来正式受任。吴邦庆这一年署理漕运总督，次年才转正。',
    1831: '琦善由四川调往直隶，鄂山获任四川总督。本纪还记王鼎和那彦宝分别暂管直隶、四川。',
    1832: '林则徐从河东调任江苏巡抚。张井被革职后仍留任办事，表记九月丁未，本纪记丙午。',
    1833: '据麟庆本传，他因母亲去世改为署理江南河道总督，服丧期满才正式受任。张井本传只记他因病回乡。',
    1834: '漕运栏的恩铭先署理，随后正式受任。十一月调任左都御史，由朱为弼接管漕运。',
    1835: '阮元入阁，《大学士年表》记二月己亥管兵部，本纪记丙申管刑部。卢坤去世，表记七月，本纪记八月。朱为弼八月请假，本纪九月记他免职。',
    1836: '程祖洛因亲丧离任。钟祥获任闽浙总督，魏元烺署理。魏元烺与早年在表中出现的魏元煜是两个人。',
    1837: '琦善守丧后又署理直隶，表记六月乙未，本纪记己未。周天爵先署理漕运，后来才正式受任。',
    1838: '宝兴年内两度获任四川总督，第二次本表和本纪记十一月，《部院大臣年表》记十月。林则徐九月奉召进京，十一月获任钦差大臣。',
    1839: '两江栏十二月去世的是陈銮。邓廷桢本传记他获调两江、云贵，都没去赴任。周天爵也未赴河南、闽浙。漕运栏的朱澍在本纪中写作朱树。',
    1840: '湖广栏「十一戊申」疑缺「月」字，本纪与湖南巡抚栏记十一月癸丑。林则徐奉召进京后，又奉命回广东候查。',
    1841: '裕谦奉命赴浙江，表记正月癸丑，本纪记己巳。本纪把他殉难与镇海失守同记在九月乙卯，表记己未。本传记他在转往余姚的途中去世。',
    1842: '漕运栏九月回乡奉养父母的是朱树，十一月守丧的是周天爵，十二月奉召进京的是廖鸿荃。南河的麟庆八月被革职后仍留任办事。东河的慧成九月署理，十一月才正式受任。',
    1843: '怡良因病卸任，表记五月戊辰，本纪记四月戊辰。耆英办完通商事务回任两江，表记九月己酉，本纪记十月己酉。表中的璧昌，本纪和本传写作壁昌。',
    1844: '两广栏原写「耆英兩江總督」。据《宣宗本纪》，耆英从两江调任两广，壁昌署理两江。桂良入觐，表记十一月己巳，本纪记乙丑。',
    1845: '惠吉正月从漕运调任陕西巡抚，随后又获调福建、云南。四月壬子本纪仍写陕西巡抚，本表记陕甘总督。十一月本纪记惠吉去世时，官职也是陕甘总督。',
    1846: '漕运栏将戊申记在十二月。本纪九月戊申记杨殿邦署理漕运，十二月癸丑才记程矞采调往云南、杨殿邦正式接任。',
    1847: '壁昌调任内大臣，李星沅接管两江，林则徐接管云贵。两江栏记三月丁未，云贵栏与陕西巡抚栏记三月乙未，本纪则把三项任命同列在二月段的乙未条。',
    1848: '徐广缙上年十二月署理两广，本年六月正式受任。耆英留京管理礼部。九月，杨以增从陕西巡抚任上接管江南河务。',
    1849: '琦善九月甲辰从四川调署陕甘，己酉正式受任。本纪记颜以燠闰四月署理河东，九月才正式受任。表中另列徐泽醇署理，具体先后待考。',
    1850: '文宗已在正月即位，次年才改元咸丰。十一月刘韵珂卸任，裕泰从湖广调闽浙，程矞采从云贵调湖广，吴文镕从浙江巡抚任上接管云贵。',
}


XIANFENG_NOTES = {
    1851: '琦善名后直接接萨迎阿暂署。本纪记五月甲辰琦善被革职逮问。舒兴阿闰八月署理陕甘，十月才正式补任。',
    1852: '吴文镕获调闽浙，云贵栏记七月壬辰，闽浙栏和本纪记十月壬辰。吴文镕本传记他当时尚未启程。湖广栏十二月被革职逮问的是徐广缙。',
    1853: '两江栏「死之」可参看陆建瀛传和祥厚传。陆建瀛被革职后，江宁将军祥厚兼署两江。二月江宁失守，两人都遇难。吴文镕调湖广，表记八月己卯，本纪记戊寅，九月到任。',
    1854: '吴文镕殉难，表记二月辛巳，本纪记正月丁卯，本传也从正月写起。本纪二月辛巳记的是台涌接任。杨霈六月署理湖广，九月正式受任。',
    1855: '官文接替杨霈任湖广总督。河东栏五月去世的是长臻，接任的是李钧。另有「蔣啓𢾙」署理，末字暂读作「扬」。',
    1856: '杨以增去世，表记正月庚申，本纪记壬戌。黄宗汉回京，本传记他因病被议降调。十二月桂良入阁，谭廷襄署理直隶。',
    1857: '叶名琛被革职，本表记十二月己未，本纪记庚申，《大学士年表》记庚戌。黄宗汉获任两广总督，柏贵署理。',
    1858: '天津失事后谭廷襄解任，本表记六月己未，本纪记庚申。张亮基先在六月获任云南巡抚，十一月才升任云贵总督。',
    1859: '王庆云与黄宗汉对调，黄宗汉后来奉召回京候补。袁甲三四月署理漕运，十月才正式受任。李钧去世，表记三月己酉，本纪记辛卯。',
    1860: '两江栏四月「癸巳殉」指徐有壬。曾国藩四月署理，六月正式受任。四川栏七月去世的是东纯，曾望颜到同治九年才去世。六月裁撤江南河道总督，次年这一栏留空。',
    1861: '七月文宗去世，仍用咸丰纪年。四川栏只列崇实，《穆宗本纪》另记骆秉章实授四川总督，崇实改任成都将军。吴棠十一月兼署漕运总督。',
}


TONGZHI_NOTES = {
    1862: '同治朝只列一栏「河道」，指河东河道。麟魁署理陕甘后去世，表记正月戊戌，本纪记己亥。沈兆霖去世，本表与本纪记七月庚子，军机表记乙酉。',
    1863: '潘铎在云南遇害，本传记在正月，本纪列在三月。劳崇光虽获任云贵总督，当时还没有到云南。',
    1864: '杨岳斌获任陕甘总督后，朝廷命他暂缓赴任。',
    1865: '吴棠曾奉命调署两广，后来请留漕运。彭玉麟辞任。张之万调任河东河道总督，河南巡抚栏记四月调动，本纪记九月任命。',
    1866: '官文被解除湖广总督职务，本表记丁巳，本纪记丁酉。次年才有革职处分。杨岳斌本传记他到次年春才获准回籍。',
    1867: '李鸿章在这一年获授湖广总督，表到同治八年才记「任」。劳崇光去世，本表记癸丑，本纪记壬子。',
    1868: '张凯嵩被免职、刘岳昭接任云贵总督，疆臣两表列在二月，本纪列在三月。表中「劉嶽昭」在本传作「劉岳昭」。',
    1869: '李鸿章十二月奉命赴贵州督师。本传说他还没有动身，朝廷就改派他去陕西。湖广总督由李瀚章署理。',
    1870: '马新贻遇刺，本表与《穆宗本纪》列在八月丁酉，本传记在七月，说他遇刺后次日去世。魁玉暂署两江，曾国藩奉命从直隶调回。',
    1871: '文煜兼署闽浙总督，十一月李鹤年接任。张兆栋转任广东巡抚，疆臣两表记同治十年，本传记十一年。',
    1872: '曾国藩去世后，何璟先署两江，十月因父丧离任，张树声接署。漕运栏的「未任」是说张树声没有到任漕运总督。',
    1873: '岑毓英兼署云贵总督，本表和本纪记同治十二年，本传记十三年。文彬十月调署山东巡抚，不久回任漕运总督。',
    1874: '李宗羲因病离任，刘坤一署两江总督。总督表和巡抚表把交接列在十二月癸酉，本纪则记在甲戌。',
}


GUANGXU_NOTES = {
    1875: '表头预列「东三省」，这一职务到光绪三十三年才设置。沈葆桢接任两江总督，同时负责南洋海防。',
    1876: '李鹤年调任河东河道总督，年表记在光绪二年，本传记在元年。',
    1877: '丁宝桢本传记他在上年就已奉命署理四川总督。本表到三月文格卸任时才列出丁宝桢。',
    1878: '沈葆桢和刘坤一分别请假，吴元炳、裕宽代管两江和两广。',
    1879: '沈葆桢去世，表记十一月乙亥，本纪记壬午。刘坤一调两江，本表与本纪记光绪五年，本传记二年。',
    1880: '刘坤一、张树声分别到任两江、两广。陕甘栏列出杨昌濬，是否正式授职还待查。',
    1881: '彭玉麟奉命署理两江总督，随后辞任。李鹤年调河南，本表记八月壬申，巡抚表记壬午。',
    1882: '李鸿章遭母丧，表记戊子，本纪记庚戌。张树声从两广调去署理直隶总督。',
    1883: '云贵栏只列岑毓英的名字。本纪记四月正式授职，上一年他已奉命署理。',
    1884: '张之洞调两广，本传记四月接替张树声，本纪在七月记下这次任命。杨昌濬调闽浙，表记己巳，本纪记戊辰。',
    1885: '福建巡抚事务归闽浙总督兼管。巡抚表还记有六月杨昌濬兼任福建巡抚的事。',
    1886: '丁宝桢去世，本表记光绪十二年，本传记十一年。刘秉璋从浙江调往四川。',
    1887: '成孚在河道栏记为九月革职。本纪在八月黄河决口后另记「革职留任」，两处是否指同一次处分仍待考。',
    1888: '吴大澂先署理河东河道总督，十二月郑州决口合龙后才获正式任命。',
    1889: '本年为己丑。张之洞由两广调任湖广，王文韶接任云贵总督。巡抚表同年写作乙丑。',
    1890: '曾国荃去世，本表记十月丁未。本纪在丁未记任命刘坤一，在庚戌记曾国荃去世。',
    1891: '刘坤一上年获任两江总督，今年三月才接任，沈秉成随即卸去署理职务。',
    1892: '卞宝第因病离开闽浙，谭钟麟奉调，希元暂署。',
    1893: '许振祎入朝觐见，由河南巡抚裕宽兼署河东河道总督。',
    1894: '谭钟麟获调四川，没有到任。张之洞署两江，表和本纪记光绪二十年十月，本传记二十一年。',
    1895: '刘秉璋革职，年表记三月，本纪记八月。崧蕃调云贵，总督表记正月，云南巡抚栏到七月才记他调离。',
    1896: '任道镕本传从上年起叙述他出任河督的事，年表到本年正月才在河道栏列出他。',
    1897: '鹿传霖离开四川，表记九月戊辰奉召进京，本纪记戊子罢职。李秉衡获调四川，是否成行待考。',
    1898: '河东河道总督一职七月裁撤，九月恢复。闽浙栏记边宝泉免职，本传记他在任上去世。',
    1899: '李鸿章本传记他十月出督两广，年表在十一月记原任总督谭钟麟奉召。',
    1900: '李鸿章调直隶，表记六月癸未，本纪记壬午。闰八月丁未是到任时间。裕禄去世后，廷雍在表中作「署」，传中作「护」。',
    1901: '李鸿章去世，表记九月己丑，本纪记己酉。漕运栏的「沈瑜」据《德宗景皇帝实录》卷487为沈瑜庆。恩寿调江苏，巡抚表记十月癸丑。',
    1902: '河东河道总督裁撤，表记正月甲申，本纪记戊寅。直隶栏的「吳重禧」在接护奏折中写作「吳重憙」，《程中丞奏稿》卷八作「吳重熹」。',
    1903: '锡良先升任闽浙总督，随后奉调四川。本传明确说这次调往四川是署理。',
    1904: '李兴锐去世、周馥署理两江，表分别记九月丁酉、庚子，本纪同记于己亥。十二月裁漕运总督，设江淮巡抚。',
    1905: '崧蕃调往闽浙，未及到任便病逝。端方补任，也没有到任，奉命出国考察政制。',
    1906: '周馥先由两江调闽浙，再转两广。丁振铎调闽浙后很快免职，是否实际到任待考。',
    1907: '东三省总督设立日期，年分栏记三月丁丑，本纪记己亥。徐世昌三月获任，五月到任。原表漕运、河道两格留空。',
    1908: '陈夔龙与赵尔巽互调，分别到湖广和四川。赵尔巽的弟弟赵尔丰改任驻藏大臣。',
    1909: '宣统朝改排九栏。闽浙、湖广提前，四川由第四栏移到第六栏。赵尔巽仍任四川总督。',
    1910: '三月裁撤奉天巡抚，由东三省总督兼管。巡抚表同年也记载了这次调整。',
    1911: '两江栏「南寧」疑为「江寧」，本纪记张人骏去了上海。湖广栏「皆未任」指魏光焘、王士珍。松寿、赵尔丰去世，本纪分别记在九月、十一月。农历十二月已是公历1912年。陈夔龙在表中作「病免」，《宣统政纪》卷70记给假三个月。',
}


SHUNZHI_PATROL_NOTES = {
    1644: '这一年只列八处巡抚。顺天栏的「如故」指宋权继续留任。',
    1645: '王文奎四月奉调，随后又留任保定，五月才调离。所以郝晋在保定栏出现了两次。',
    1646: '上年的「安庐池太」改题「安徽」。宁夏栏中，张尚接任后，十月又由胡全才接替。',
    1647: '偏沅栏的「高光斗」，前两年和《世祖本纪》都写作「高斗光」。',
    1648: '耿焞升任宣大山西总督。本表与《世祖本纪》记三月辛酉，总督表记三月辛未。',
    1649: '五月裁天津、凤阳、安徽三处巡抚。八月兼管保定的是直隶、山东、河南总督，总督表与本传作张存仁，本纪作张孝仁。',
    1650: '保定不再单列。甘肃栏中的石维崐是否担任巡抚，尚待查证。',
    1651: '江宁栏里，十月罢职、十二月自缢都指土国宝。同月周国佐获任江宁巡抚。',
    1652: '登莱巡抚在四月裁撤。今年仍列朱国柱，次年表头才去掉登莱一栏。',
    1653: '河南栏中，雷兴八月获任，十一月亢得时接替。据雷兴本传，他还没到任就去世了。',
    1654: '顺天栏写董天机巡抚直隶。郧阳栏胡全才的「己酉」在《世祖本纪》里是正月，不接前面的二月。',
    1655: '佟国器和宜永贵在三月互调，分别去南赣和福建。郎廷佐任江西巡抚，本传记在上年。',
    1656: '郎廷佐升任江南江西总督，本传比年表早记一年。张朝璘接任江西巡抚，本表和本纪记闰五月，户部表记六月调离。',
    1657: '九月辛丑，亢得时由河南升任漕运总督，李国英由四川升任川陕总督。',
    1658: '佟国器转任浙江，浙江栏记六月壬寅，南赣栏与本纪记壬申。董应魁的任职地，本表作广东，卷178同日作河南。',
    1659: '蒋国柱三月从操江调往江宁，八月被罢免。操江栏的朱衣助、宜永贵先后任安徽巡抚，提督操江。',
    1660: '安徽、凤阳排在江宁之后，操江不再单列。陕西栏的张瑃，本纪作张椿。郧阳栏的白秉真，本纪作白秉贞。',
    1661: '韩世琦六月任顺天巡抚。十月辛酉，朝廷裁撤这一职务，韩世琦同日调往江宁。',
}


KANGXI_EARLY_PATROL_NOTES = {
    1662: '九月裁延绥巡抚，林天擎改任南赣巡抚。董卫国在本表和《圣祖实录》卷三任江西巡抚，本传写作山西。',
    1663: '四川栏的刘格后来改名张德地。广西栏仍列屈尽美，总督表记他在这一年接替于时跃。',
    1664: '四月裁郧阳抚治，本年仍列王来任。广西栏再次写屈尽美升迁，是否与元年所记为同一事，尚待查证。',
    1665: '五月裁凤阳、宁夏、南赣三处巡抚。三栏次年撤去，表格从二十一栏缩为十八栏。',
    1666: '王登联因反对圈地获罪。保定栏记十二月庚申罢职，本纪另记十一月下狱、十二月丙寅遇害。',
    1667: '首栏由保定改题直隶。山东巡抚周有德十二月升任两广总督，下一年山东栏还写着「迁」。',
    1668: '四川栏的刘格从这一年起改名张德地。范承谟任浙江巡抚，本表记十二月庚辰，本纪记癸酉。',
    1669: '马雄镇获任山西巡抚，本传说他未到任就改派广西。达尔布从陕西调往山西，两个栏里都记在十一月己亥。',
    1670: '金光祖由广西巡抚升任两广总督。本表和《圣祖本纪》作二月癸酉，总督表作癸巳。',
    1671: '袁懋功奉调浙江，没有成行。七月丁未，袁懋功、范承谟分别留任山东、浙江。十一月张凤仪才接替袁懋功。',
    1672: '七月郎廷相因家丧离任，佟凤彩在闰七月接任河南巡抚。田逢吉转任浙江，本表记十月，户部表记十二月调离。',
    1673: '云南栏记吴三桂起兵、朱国治遇害。本纪说十二月丙辰是朝廷接到消息的日子，不能据此确定朱国治的死日。',
    1674: '原文从今年起连续五年只列到广西，末尾云南、贵州两栏没有对应的原文。广西栏的「被执」指马雄镇被孙延龄拘禁。',
    1675: '江西栏记白色纯去世，郎廷相获任，佟国桢接替。佟国桢的本传写作佟国正，未提郎廷相。',
    1676: '恢复郧阳抚治，在江西之后增一栏。江宁栏的马祐，本传写作玛祜。慕天颜所任的官职，本纪称江苏巡抚。',
    1677: '靳辅由安徽巡抚调任河道总督。甘肃栏的花善，本传作华善。接任的鄂善是从云贵总督降调而来。',
    1678: '福建栏记杨熙退休，吴兴祚五月癸丑接任。本纪在戊申条下记杨熙免职、吴兴祚获任。',
    1679: '云南、贵州两栏重新有了人名，分别是李天浴和杨雍建。麻勒吉在广西是署理巡抚。',
    1680: '直隶巡抚于成龙是山西永宁人。本表记他二月乙亥获任，本纪记丙子。伊辟任云南巡抚，本表记六月，本纪记三月。',
    1681: '于成龙调任两江总督，临行前推荐了同名的通州知州。江西与广东栏的李士桢是同一人，十二月辛丑从江西调往广东。',
}


KANGXI_MIDDLE_PATROL_NOTES = {
    1682: '董国兴从河南调往福建，两栏都记二月丙戌。福建栏还列吴兴祚，总督表已在上年十二月记他出任两广总督。',
    1683: '韩世琦从偏沅调往四川，丁思孔接任偏沅巡抚。江西巡抚安世鼎的任命在闰六月。',
    1684: '汤斌接任江宁巡抚，本纪称江苏巡抚，日期作六月丁巳，本表作乙卯。山东栏徐旭龄、张鹏的迁转，本表记九月，部院表记八月。',
    1685: '韩世琦因家丧卸任四川巡抚，姚缔虞接任。范承勋任广西巡抚，本表记二月己未，本纪列在庚申条下。',
    1686: '新任直隶巡抚于成龙字振甲，和康熙十九年获任的山西永宁人于成龙同名。石琳由湖广转任云南，张汧接任湖广巡抚。',
    1687: '表头还写江宁，田雯的任命已写江苏巡抚。湖广栏记张汧被罢、柯永升接替，下一年二月又记柯永升任职。',
    1688: '河南栏「很難巡撫」据丁思孔本传应读作河南巡抚。「夏包子」是夏逢龙的外号。柯永升之死，本表和本纪记六月投井，柯永升、叶映榴两传记五月自缢。',
    1689: '第二栏表头从江宁改为江苏。金鋐被罢、张鹏翮接任浙江巡抚，本表记三月，本纪记二月。',
    1690: '郭世隆接替字振甲的于成龙任直隶巡抚。郑端从偏沅调到江苏，于养志接任偏沅巡抚。',
    1691: '田雯八月因家丧离任，卫既齐九月癸丑接任贵州巡抚。都察院表也在这一天记卫既齐调离左副都御史一职。',
    1692: '湖广栏「癸巳年遐齡代」中，癸巳是十月的日子，年遐龄是接任者的姓名。宋荦由江西调往江苏，本纪称江宁巡抚。',
    1693: '噶尔图从四川调往山西，于养志接任四川巡抚。贵州巡抚卫既齐被罢，年表记在上年十二月，本纪在今年二月记革职遣戍。',
    1694: '广东新任巡抚高承爵从安徽调来，安徽由佟国佐接替。偏沅栏「王樑」即总督表所载的漕运总督王梁。',
    1695: '山西巡抚被罢，本表作噶尔图，本纪作噶世图。都察院表曾先后列出这两个名字，此处保留原文差异。',
    1696: '线一信从安徽调往浙江。浙江栏首列张鹏翮，兵部表早在康熙三十三年已记他出任兵部右侍郎。',
    1697: '浙江栏「張勄」在《浙江通志》卷一百二十一写作张敏，前任是线一信，后任是张志栋。',
    1698: '山东和安徽两栏的李鈵是同一人。本传说他因病辞去山东巡抚的任命，后来改授安徽巡抚。于成龙这次带总督衔管理直隶巡抚事务。',
    1699: '彭鹏四月辛酉接替王起元任广西巡抚。本纪和年表记日相同。山西一栏的噶礼，后来升任户部侍郎。',
    1700: '华显获任甘肃巡抚，尚未到任就改派陕西。甘肃栏先记喀拜因家丧离任，后记他留任守丧。十二月萧永藻、彭鹏在两广互调。',
    1701: '齐世武十月先任陕西巡抚，又改任甘肃巡抚。江西巡抚马如龙的卒年，本传记在今年，表中却到下一年才写「卒」。',
}


KANGXI_LATE_PATROL_NOTES = {
    1702: '江西栏记马如龙去世，本传记在上年。偏沅巡抚金玺十二月升任刑部右侍郎，赵申乔从浙江调来接任。',
    1703: '李光地仍管直隶巡抚事务。喻成龙从安徽升任湖广总督，两份疆臣表都记四月戊戌，本纪列在丁亥条下。',
    1704: '贝和诺从四川升任兵部右侍郎，年表记在今年，本传记在上年。于准任贵州巡抚，表记四月辛酉，本纪记五月辛酉。',
    1705: '赵弘燮从河南调任直隶巡抚，于准从贵州调任江苏巡抚。两位前任李光地、宋荦同日转任京官。',
    1706: '萧永藻从广西升任兵部右侍郎，梁世勋接任广西巡抚。郭瑮接替佟毓秀任云南巡抚。',
    1707: '福建栏记李斯义去世、张伯行继任。张伯行本传还记下了康熙帝亲自举荐他的经过。',
    1708: '山东栏写「蔣承錫」，本纪同日及本传、总督表作蒋陈锡。陈诜从贵州调往湖广，刘荫枢接任贵州巡抚。',
    1709: '叶九思八月获任四川巡抚，九月改调安徽。年羹尧出任四川巡抚，表记九月甲申，本纪列在庚寅条下。',
    1710: '王度昭从户部右侍郎调任浙江巡抚，户部表姓名倒作王昭度，日期同为九月丙午。',
    1711: '绰奇获任福建巡抚，因父丧未能赴任。《圣祖实录》卷二百四十八记他留任左副都御史。十一月觉罗满保接任福建巡抚。',
    1712: '江西栏只写郎廷极迁任，总督表记他先署两江总督，后任漕运总督。江苏栏列张伯行，本纪二月另记他因互相参劾解任。',
    1713: '表头仍题偏沅，李发甲的任命已称湖南巡抚。十二月他因家丧离任。',
    1714: '李锡从湖南调任河南巡抚，陈瑸接任。表中姓名写作「陳璸」，本传称其官职为偏沅巡抚。',
    1715: '施世纶获任云南巡抚，本表记在上年十二月，本传记在今年。他未赴云南，二月即改任漕运总督。',
    1716: '贵州栏的三月和闰三月要分开看。刘荫枢三月奉派出差，白潢闰三月接任，十月刘荫枢回任。',
    1717: '朱轼出任浙江巡抚，本表记二月辛卯，本纪记正月壬午。李发甲和刘殿衡分别列在偏沅、湖广两栏。',
    1718: '四川栏仍列年羹尧。本传记他升任四川总督后，仍兼管巡抚事务。',
    1719: '绰奇十月奉派出差，花鄯署理甘肃巡抚。这里的名字是花鄯，和花善要分开。',
    1720: '杨名时在云南先署理巡抚，后正式任职。十一月任命的日子，表记壬午，本纪记戊寅。',
    1721: '德音、卢询、色尔图分别署理山西、甘肃、四川巡抚。德音到次年十二月才正式出任山西巡抚。',
    1722: '年希尧署理广东巡抚，杨宗仁升任湖广总督。十一月起可对读世宗本纪，次年才改元雍正。',
}


YONGZHENG_PATROL_NOTES = {
    1723: '表头仍用湖广、偏沅，格内已称湖北、湖南。江西栏裴姓巡抚姓名中间的缺字，据卷二百九十二本传补读为裴幰度。',
    1724: '十月直隶巡抚改为直隶总督，李维钧随之改任。田文镜在河南，本纪和本传都说是署理。甘肃栏的胡斯恒，年羹尧传作胡期恒。',
    1725: '直隶改设总督后，巡抚表从江苏起列。甘肃栏末尾追记正月的事，湖北栏末尾追记三月的事。广西栏「李馥」据总督表和蔡珽传应读作李绂，他从广西升任直隶总督。',
    1726: '伊都立从山西调往江西，法敏从四川调往陕西。山东栏记塞楞额署理巡抚，本传还记他在雍正二年就曾署理此职。',
    1727: '甘肃栏「鍾保護甘肅巡撫」中，钟保是人名，护指暂管巡抚印务，见《朱批谕旨》卷一百三十六。宪德与马会伯在湖北、四川互调。',
    1728: '广西栏记五月癸丑金鉷任巡抚，本传也记他这年由广西布政使升任，本纪同日却写郭沭。沈廷正调往云南后仍留署贵州。',
    1729: '江苏栏七月罢的是王玑，江西栏张坦麟来京在闰七月。湖北栏十一月迁任的是马会伯，兵部表在同日记前任调离，由他接任尚书。赵弘恩此前已调湖南。',
    1730: '福建栏从今年到雍正十一年都写「陳世倕」。《世宗实录》卷九十四记河南布政使赵国麟升任福建巡抚，赵国麟本传也记他由福建调往安徽。这里保留表文，相关任命可在赵国麟名下查到。',
    1731: '浙江栏「梳浙江巡撫」的「梳」应读作「署」。江苏栏同日记王国栋调离，本传明记他先后署理江苏、浙江巡抚。蔡仕舢仍列浙江，本传却说他上年已被降调。',
    1732: '广东栏「楊允斌」在下一年和本传都写作杨永斌。本传记他春天署理，秋天正式任职。贵州栏元展成也是先署理，十二月才正式任职。',
    1733: '高其倬署江苏巡抚、赵弘恩署两江总督，两份年表记九月己卯，本纪记八月丁卯。王士俊兼管河南巡抚，本传在上年升任河东总督时已提到。',
    1734: '赵国麟从福建调安徽，福建栏记十月己未调离，安徽栏在十一月己未王纮迁任后列他接任，月份有出入。卢焯接任福建巡抚。',
    1735: '湖北、四川两栏的杨馥，鄂昌传和下一卷写作杨馝。河南栏的富德，高宗本纪和王士俊传都写作傅德。高宗已经即位，十一月、十二月仍用雍正十三年。',
}


QIANLONG_EARLY_PATROL_NOTES = {
    1736: '表头有贵州一栏，原文从元年到十一年都只排到云南，贵州留空。湖南栏钟保调湖北、高其倬接任，表记六月戊午，本纪记七月戊午。河南栏「富德」在本纪写作傅德。',
    1737: '杨永斌先从广东调到湖北，再调江苏。调江苏，表记八月乙未，本纪记九月乙未。甘肃栏只列刘于义，本纪九月已记元展成出任甘肃巡抚。',
    1738: '甘肃栏今年才列元展成。三月崔纪和张楷互调，本纪称陕西巡抚为西安巡抚。九月裁撤浙江总督，恢复设置浙江巡抚，卢焯从福建调来。',
    1739: '徐士林奉命代管江苏巡抚事务，本传记他因母亲病重未能前往。四川栏在方显之前列杨馝，本纪记从四川调到山东的是硕色。河南栏「雅爾度」在本纪写作雅尔图。',
    1740: '江西栏的「包括」是人名。杨超曾传提到江西巡抚包括，下一年本表又记他回到原职。广东栏王谟奉召，表记十一月己酉，本纪记己卯。',
    1741: '江苏栏徐士林名下写「免」，本纪记准假省亲。陈大受六月先署理，九月正式受任。陈宏谋从甘肃调江西，表记九月乙亥，本纪记甲戌。',
    1742: '喀尔吉善在山西、安徽两栏都出现了。据本纪，十二月张楷奉召回京，喀尔吉善从山西调任安徽。山西栏到下一年才写「迁」。',
    1743: '刘于义从福建调往山西，两栏分别写二月庚午、二月甲午。孙嘉淦本传说他奉命署理福建巡抚，却没有赴任。硕色调河南、纪山接四川，表记闰四月，本纪记五月。',
    1744: '山西栏从九年到十一年都写「傅恆」。本纪八年十月记阿里衮出任山西巡抚，十一年九月又记他因病由班第代署。这里保留表文。湖北栏许容的任命在二月撤回，晏斯盛留任。',
    1745: '山西栏仍写「傅恆」，与本纪和阿里衮传所记的山西任职有出入。四月准泰从安徽调广东，策楞从广东巡抚升任两广总督，魏定国接任安徽巡抚。',
    1746: '山西栏爱必达之前写「傅恆」，本纪记调往山东的是阿里衮。江苏栏安宁是署理。陈宏谋九月由陕西调江西，十月再与湖北巡抚开泰互调，表记己卯，本纪列在戊寅条下。',
}


def province_rows(v, rows, ps, grid, positions, text, section, tables, paragraphs, first, last):
    paired = v in (197,201)
    assert len(ps) == len(rows) == len(grid)
    if paired:
        starts = list(range(0, len(rows), 2))
    else:
        starts = [0] + [y-first+k for k,y in enumerate([start for _,start in ERAS if first < start <= last],1)]
    kind = ['总督、河督与漕督','巡抚','将军、都统与大臣'][(v-197)//4]
    year = first
    for start,end in zip(starts,starts[1:]+[len(rows)]):
        size = end-start-1
        assert size == 1 if paired else size > 0
        tid = f'qing-shigao-v{v}-{year}'
        view = []
        period = str(year) if paired else f'{year}—{year+size-1}'
        for idx in range(start,end):
            p,r = ps[idx],rows[idx]
            loc = p['locator']
            raw = text[loc['char_start']:loc['char_end']]
            assert raw == r['text'] and loc['element_paths'] == r['element_paths']
            assert M.sha(raw.encode()) == loc['raw_excerpt_sha256'] and p['section_id'] == section['id']
            offset = int(paired and idx != start)
            cells = grid[idx]
            assert [c[:3] for c in cells] == [[j,1,2 if paired and j == 0 else 1]
                for j in range(offset,24 if v == 197 and offset and 1649 <= year <= 1651 else 25)]
            parts = [''] * 25
            fragments, covered = [], set()
            for f in r['cell_fragments']:
                ri,ci = positions[f['path']]
                a,b = f['start'], f['end']
                assert ri == idx
                parts[ci+offset] += raw[a:b].strip()
                fragments.append([ci,a,b])
                covered.update(range(a,b))
            assert all(ch.isspace() or k in covered for k,ch in enumerate(raw))
            entry = dict(content_sha256=loc['raw_excerpt_sha256'],table_id=tid,
                         row_index=idx-start,fragments=fragments)
            paragraphs[p['id']] = entry
            if idx == start:
                width = max(i for i,s in enumerate(parts) if s)+1
                labels = parts[:width]
                assert all(labels[1:]) and bool(labels[0]) == paired
                labels[0] = labels[0] or '年分'
                if v == 197 and year == 1646:
                    assert labels[5:] == ['總河','淮揚']
                    labels[5:] = ['淮揚','總河']
                    entry['calendar_note'] = '原表末两栏题为总河、淮扬。前后两年均由王文奎督淮扬、杨方兴督河道，依此对调栏题排读。'
                if v == 197 and year == 1661:
                    assert labels[16:18] == ['雲貴','雲貴']
                    labels[17] = '雲南'
                    entry['calendar_note'] = '原表两栏都题云贵。前栏记赵廷臣调往浙江，后栏记卞三元受命。《圣祖本纪》记卞三元任云南总督，与次年表头相合，后栏按云南排读。'
                if v == 197 and year == 1662:
                    assert labels[4:7] == ['陝西','河南','陝西']
                    labels[4] = '山西'
                    entry['calendar_note'] = '原表两处题陕西。前一栏明记白秉真任山西总督，前后两年同栏也都题山西，依此排读。'
                tables[tid] = dict(id=tid,section_id=section['id'],columns=width,rows=view,
                    caption=f'疆臣年表 · {kind} · {period}年',column_labels=labels,header_paragraph_ids=[p['id']])
            elif v == 197 and year == 1645:
                assert labels[1] == '天津' and '總督淮揚' in parts[1] and parts[7] == '楊方興' and not parts[8]
                # Keep the missing first column empty. The original text and
                # excerpt offsets remain unchanged.
                fragments[:] = [[ci+1,a,b] for ci,a,b in fragments]
                entry['calendar_note'] = '原表首条写王文奎总督淮扬，却排在天津栏。依七条记载中的辖区及前后年总河任官，天津留空，其余依次右移一栏。'
            assert not any(parts[width:]) and all(i < width-offset for i,_,_ in fragments)
            view.append(cells[:width-offset])
            if idx == start:
                continue
            original = labels[0] if paired else parts[0]
            variant = PROVINCE_VARIANTS.get((v,year))
            if variant:
                assert original.startswith(variant)
                if '月' in variant:
                    entry.update(calendar_year=year,calendar_note=f'原表作「{variant}」，据前后年次及干支，按「{variant.replace("月","年")}」排读。')
                else:
                    entry.update(calendar(year,variant,{year:variant}))
            else:
                entry.update(calendar(year,original,{}))
            if v == 197 and year == 1644:
                assert '楊方興' in parts[3]
                entry['calendar_note'] = '杨方兴在本表和本传中均任河道总督，《世祖本纪》同日写作河南总督。'
            if v == 197 and year == 1651:
                assert '佟養甲殉難' in raw
                entry['calendar_note'] = '佟养甲殉难一事列在顺治八年，《广东通志》和《西南纪事》记在顺治五年，卒年存疑。'
            if v == 197 and 1656 <= year <= 1658:
                assert '郎廷極' in parts[2]
                entry['calendar_note'] = '江南江西栏原作郎廷极。据《世祖本纪》和郎廷佐本传，此处是郎廷佐。' + (
                    '年表和本纪记他在顺治十三年接任，本传记在十二年。' if year == 1656 else '')
            if v == 197 and year == 1660:
                assert '朱之錫回任' in parts[5]
                entry['calendar_note'] = '湖广栏末句「十二月，朱之錫回任」指他回任河道总督。朱之锡本传记载他守丧后复职，次年本表也将他列在总河栏。'
            if v == 197 and year == 1684:
                # The final cell runs two offices together. Move only the
                # annotation, keeping every original code point addressable.
                assert parts[8:10] == ['邵甘','靳輔十二月戊戌罷。丙午，徐旭齡漕運總督。']
                i,a,b = fragments[-1]
                assert i == 8 and raw[a:b] == parts[9]
                fragments[-1:] = [[8,a,a+2],[7,a+2,b]]
                entry['calendar_note'] = '原表把「十二月戊戌罷」以下文字排在靳辅名后。对照《清史稿》另一排印本和次年任官，罢职的是邵甘，接任漕运总督的是徐旭龄。此处将小注归入总漕栏，靳辅仍列总河。'
            if v == 197 and year == 1668:
                entry['calendar_note'] += ' 甘文焜调任云贵总督，本表和直隶巡抚栏记十二月己卯，《圣祖本纪》作癸酉。'
            if v == 197 and year == 1670:
                entry['calendar_note'] = '金光祖由广西巡抚升任两广总督，本表记二月癸巳，《圣祖本纪》和广西巡抚栏均作癸酉。'
            if v == 197 and year == 1674:
                entry['calendar_note'] = '福建栏「被幽」指范承谟被拘禁。《圣祖本纪》记耿精忠起兵后拘禁了范承谟。'
            if v == 197 and year == 1676:
                entry['calendar_note'] = '据郎廷相本传，郎廷佐去世后，弟弟郎廷相接任福建总督。年表记七月戊申，《圣祖本纪》作庚子。'
            if v == 197 and year == 1678:
                entry['calendar_note'] = '郎廷相被免、姚启圣接任，年表分记为五月己酉、癸丑，《圣祖本纪》把两事都记在五月戊申。'
            if v == 197 and year == 1688:
                entry['calendar_note'] = '两江栏的傅拉塔，本传写作傅腊塔。湖广总督一职在三月裁撤，九月恢复。'
            if v == 197 and year == 1692:
                entry['calendar_note'] = '接替靳辅出任河道总督的于成龙字振甲，与先前任两江总督、字北溟的于成龙是两个人。年表记交接在十二月壬子，《圣祖本纪》列在壬午条下。'
            if v == 197:
                notes = {
                    1694: '范承勋三月由云贵总督调任左都御史，六月再调两江。傅拉塔即傅腊塔，年表记六月戊戌去世，《圣祖本纪》把死讯和赐谥列在七月己丑。',
                    1695: '董安国先任漕运总督，后接替于成龙任河道总督。偏沅巡抚栏在同一调任日写作董国升。',
                    1698: '张鹏翮调任两江总督，本表和《部院大臣年表》记十一月壬辰，《圣祖本纪》作庚寅。',
                    1704: '觉罗华显之死，本表系于康熙四十三年（1704年），本传记作四十二年（1703年）。正月辛酉是博霁兼任川陕总督的日期。',
                    1705: '喻成龙罢职，本表记八月己酉，《圣祖本纪》把他和石文晟的交接都记在戊午。',
                    1706: '两广栏赵弘灿名下原作「兩江總督」。《圣祖本纪》明确写作广东广西总督，次年赵弘灿也列在两广栏。当年接任两江总督的是邵穆布。',
                    1709: '噶礼出任两江总督，本表与《部院大臣年表》记七月辛卯，《圣祖本纪》作庚寅。',
                    1710: '郭世隆由湖广总督调任刑部尚书，本表与《圣祖本纪》记十月丙子，《部院大臣年表》作十一月丁卯。',
                    1712: '噶礼二月解任受查，十月被夺职。署理两江总督的郎廷极时任江西巡抚，与顺治年间的郎廷佐是两个人。总漕栏「丙丙寅」多一「丙」，两江栏和江西巡抚栏均作丙寅。',
                    1713: '湖广栏鄂伦特，本传和《圣祖本纪》写作额伦特。年表记四月癸亥任命，本纪作甲寅。',
                    1715: '郎廷极去世，本表记二月己巳。《圣祖本纪》在二月己巳记施世纶接任，四月壬午才记郎廷极的死讯。',
                    1718: '本年川陕、四川、陕西三栏并见。年羹尧由四川巡抚升为四川总督，鄂海从川陕总督调任陕西总督。',
                    1721: '总河栏原作「署河東總督」。《圣祖本纪》和陈鹏年本传均作署河道总督。年羹尧本年兼管川陕，四川栏仍列其名。',
                    1722: '据《圣祖本纪》，高其倬二月署理云贵总督，施世纶五月去世，张大有署理漕运总督。陈鹏年十二月由署理转为正式任职。',
                    1727: '浙江栏「十一丁巳」脱一「月」字。《世宗本纪》在十一月丁巳记浙江巡抚李卫升任总督。',
                    1729: '《齐苏勒传》记齐苏勒在雍正七年春去世。此后总河栏仍沿列其名，不能据此推定继续在任。副总栏的嵇曾筠三月改任东河总督。',
                }
                if year in notes:
                    entry['calendar_note'] = notes[year]
                if 1730 <= year <= 1735:
                    entry['calendar_note'] = '总河栏沿列齐苏勒。按本传，他已在雍正七年（1729年）春去世。此处保留表中文字。'
            if v == 197 and year == 1730:
                entry['calendar_note'] += ' 沈廷正的任命原排在南河栏。按《世宗实录》卷九十七，他由云南巡抚升任河东河道总督，次年也从东河栏调出。'
            if v == 198 and year in QIANLONG_NOTES:
                entry['calendar_note'] = QIANLONG_NOTES[year]
            if v == 199 and year in JIAQING_NOTES:
                entry['calendar_note'] = JIAQING_NOTES[year]
            if v == 199 and year in DAOGUANG_NOTES:
                entry['calendar_note'] = DAOGUANG_NOTES[year]
            if v == 200 and year in XIANFENG_NOTES:
                entry['calendar_note'] = XIANFENG_NOTES[year]
            if v == 200 and year in TONGZHI_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + TONGZHI_NOTES[year]
            if v == 200 and year in GUANGXU_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + GUANGXU_NOTES[year]
            if v == 201 and year in SHUNZHI_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + SHUNZHI_PATROL_NOTES[year]
            if v == 201 and year in KANGXI_EARLY_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + KANGXI_EARLY_PATROL_NOTES[year]
            if v == 201 and year in KANGXI_MIDDLE_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + KANGXI_MIDDLE_PATROL_NOTES[year]
            if v == 201 and year in KANGXI_LATE_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + KANGXI_LATE_PATROL_NOTES[year]
            if v == 201 and year in YONGZHENG_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + YONGZHENG_PATROL_NOTES[year]
            if v == 202 and year in QIANLONG_EARLY_PATROL_NOTES:
                entry['calendar_note'] = entry.get('calendar_note', '') + QIANLONG_EARLY_PATROL_NOTES[year]
            year += 1
    assert year == last+1


def build():
    meta = json.loads(INDEX.read_text())
    source = meta['inputs'][0]
    assert meta['source_version'] == '99ab36d27b5e'
    for path, digest in [(source['mapped_source_file'],source['mapped_source_sha256']),
                         (source['source_file'],source['source_sha256']),
                         (meta['paragraph_file'],meta['paragraph_sha256']),
                         (meta['sections_file'],meta['sections_sha256'])]:
        assert M.sha((ROOT/path).read_bytes()) == digest, path
    text = (ROOT/source['mapped_source_file']).read_bytes().decode()
    sections = json.loads((ROOT/meta['sections_file']).read_text())
    selected = {v: [] for v in range(174, 209)}
    contents = {}
    with gzip.open(ROOT/meta['paragraph_file'],'rt') as stream:
        for line in stream:
            p = json.loads(line)
            v = p['volume_candidate']
            if p['section_id'] == sections[0]['id'] and p['kind']=='front_matter':
                match = re.fullmatch(r'巻(\d+) (.+)',p['text'])
                if match:
                    n = int(match[1])
                    assert n not in contents
                    contents[n] = match[2]
            if v in selected and p['kind']=='table_row':
                selected[v].append(p)
    divisions = [dict(id=k,title=name,start_volume=a,end_volume=b)
                 for k,name,_,a,b in DIVISIONS] + [dict(id='appendix',title='附录')]
    tables, paragraphs = {}, {}
    with ZipFile(ROOT/source['source_file']) as z:
        for v, first, last in [(174,1636,1795),(175,1796,1911),(176,1729,1820),(177,1821,1911),
                *((v,*MINISTRIES[(v-178)//2]) for v in range(178,196)), (196,1901,1911), *PROVINCES]:
            ps = selected[v]
            member = sections[v]['epub_member']
            raw = z.read(member)
            assert M.sha(raw) == sections[v]['member_sha256']
            rows = [r for r in M.EPUB.extract(raw,capture_layout=True)[1] if r['kind']=='table_row']
            prefix = rows[0]['cell_fragments'][0]['path'].split('/tr[')[0]
            paths = M.elements(ET.fromstring(raw).find('h:body', M.EPUB.NS))
            grid, positions, width = M.grid([(k,e) for k,e in paths.items()
                if k.startswith(prefix+'/tr[') and M.tag(e)=='tr'])
            # The source members end with a cell-free <tr>. Never discard an empty cell.
            if grid[-1] == []:
                grid.pop()
            if 197 <= v <= 208:
                assert width == 25
                province_rows(v, rows, ps, grid, positions, text, sections[v], tables, paragraphs, first, last)
                continue
            if v == 196:
                assert width == 60
                reform_rows(rows, ps, grid, positions, text, sections[v], tables, paragraphs)
                continue
            if 178 <= v <= 195:
                ministry_rows(v, rows, ps, grid, positions, text, sections, tables, paragraphs, first, last)
                continue
            if v in (176, 177):
                assert width == 2
                council_rows(v, rows, ps, grid, positions, text, sections, tables, paragraphs, first, last)
                continue
            assert len(rows) == len(ps) == last-first+2
            assert len(grid) == len(ps) and width == 3
            assert all([c[:3] for c in row]==[[0,1,1],[1,1,1],[2,1,1]] for row in grid)
            tid = f'qing-shigao-v{v}'
            tables[tid] = dict(id=tid,section_id=sections[v]['id'],columns=3,rows=grid,
                caption=f'大学士年表{"一" if v==174 else "二"} · {first}—{last}年',
                header_paragraph_ids=[ps[0]['id']])
            for i,(p,r) in enumerate(zip(ps,rows)):
                loc = p['locator']
                original = text[loc['char_start']:loc['char_end']]
                assert original == r['text'] and loc['element_paths']==r['element_paths']
                assert M.sha(original.encode()) == loc['raw_excerpt_sha256']
                assert p['section_id']==sections[v]['id']
                fragments, covered = [], set()
                for f in r['cell_fragments']:
                    ri,ci = positions[f['path']]
                    assert ri==i
                    a,b=f['start'],f['end']
                    # Line breaks only between complete entries, never within a note.
                    cuts = [a]
                    if i and ci:
                        depth = 0
                        for k in range(a,b):
                            depth += (original[k]=='〈') - (original[k]=='〉')
                            if not depth and original[k]==' ':
                                cuts.append(k+1)
                        assert depth == 0, p['id']
                    fragments.extend([ci,left,right] for left,right in zip(cuts,cuts[1:]+[b])
                                     if left < right)
                    covered.update(range(a,b))
                assert all(ch.isspace() or k in covered for k,ch in enumerate(original))
                if not i:
                    assert [s.strip() for s in original.split('\t')]==['年分','大學士','協辦']
                entry = dict(content_sha256=loc['raw_excerpt_sha256'],table_id=tid,
                             row_index=i,fragments=fragments)
                if i:
                    assert fragments[0][0]==0
                    entry.update(calendar(first+i-1, original.split('\t')[0].strip()))
                paragraphs[p['id']] = entry
    return dict(format_version=1,book_key=meta['book_key'],source_version=meta['source_version'],
                source_sha256=source['mapped_source_sha256'],epub_sha256=source['source_sha256'],
                offset_unit='unicode-codepoints',calendar_reference=REFERENCE,divisions=divisions,
                chapters=list(chapters(sections,contents)),tables=tables,paragraphs=paragraphs,
                annotations={},calendar_groups={},calendar_paragraphs={})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check',action='store_true')
    args = parser.parse_args()
    data = build()
    if args.check:
        assert json.loads(OUTPUT.read_text()) == data
    else:
        OUTPUT.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(len(data['chapters']), 'sections,', len(data['paragraphs']), 'rows including headers')

