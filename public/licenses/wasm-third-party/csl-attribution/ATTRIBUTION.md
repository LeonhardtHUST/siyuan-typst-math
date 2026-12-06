# 内嵌 CSL 样式与 locale 署名清单

`typst_ts_web_compiler_bg.wasm` 里带着一批 CSL 引用样式和 locale。它们来自 hayagriva 0.8.1 的 `archive` feature，按 CC BY-SA 3.0 授权。本文件按 CC BY-SA 3.0 §4(c) 的要求列出每个条目的作者和来源，机器可读的记录在同目录的 [SOURCE.json](SOURCE.json)。渲染器 WASM（`typst_ts_renderer_bg.wasm`）里没有这批数据。

## 来源与核对

- 版本是 hayagriva 0.8.1。crate 从 crates.io 下载：https://static.crates.io/crates/hayagriva/hayagriva-0.8.1.crate，343788 字节，SHA-256 `954907554bb7fcba29a4f917c2d43e289ec21b69d872ccf97db160eca6caeed8`，与 crates.io API（https://crates.io/api/v1/crates/hayagriva/0.8.1）公布的 checksum 相同；API 记录的 crate 大小也是同一个数。
- `archive` 是 hayagriva 的默认 feature（`default = ["biblatex", "archive"]`，`archive = ["ciborium"]`），所以编译器 WASM 一定带着这批数据。
- 归档由 hayagriva 仓库里的 `tests/archiver.rs` 生成：样式取自 citation-style-language/styles 的 master，locale 取自 citation-style-language/locales 的 master，`alphanumeric` 是 hayagriva 自己维护的 `styles/alphanumeric.csl`。它把每个 XML 解析成 citationberg 类型再序列化成 CBOR；`src/csl/archive.rs` 用 `include_bytes!` 把 81 个样式和 56 个 locale 编进库。
- 本清单直接解码 crate 内的 `archive/styles/*.cbor` 和 `archive/locales/*.cbor`，读 `<info>` 里的 title、id、author、contributor、rights、link、updated。CBOR 按 RFC 8949 解码，顶层是 map，`info` 是其中一个键；条目名和 `include_bytes!` 列表逐一对上，没有多也没有少。
- 二进制核对：81 个样式的 CSL id 全部能在 `public/wasm/typst_ts_web_compiler_bg.wasm` 里找到；56 个 locale 各取一条最长的词条，也都能在同一个 WASM 里找到；同一个 WASM 里 CC BY-SA 的 rights 原文出现 136 次，正好是 80 个样式加 56 个 locale。渲染器 WASM 里找不到任何一条。

## 许可

- 81 个样式里 80 个的 rights 原文是“This work is licensed under a Creative Commons Attribution-ShareAlike 3.0 License”，许可链接 http://creativecommons.org/licenses/by-sa/3.0/。
- 例外是 `alphanumeric`：它是 hayagriva 自己写的样式，id 是 `http://typst.org/csl/alphanumeric`，rights 原文是 `MIT OR Apache-2.0`，没有许可链接字段，也没有 link 和 updated。
- 56 个 locale 的 rights 原文与上面相同，许可链接同样是 http://creativecommons.org/licenses/by-sa/3.0/。
- hayagriva 的 NOTICE 把 `archive/` 下的样式和 locale 整体归到 CC BY-SA 3.0 DEED 下，原文随附在 `licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt` 的 hayagriva 块里。

## 未改编的依据与边界

依据来自生成器代码：归档的每一步是解析 XML、序列化 CBOR，没有删改样式内容；`STYLE_IDS` 只做白名单筛选。本插件用的是 crates.io 上发布的 hayagriva 0.8.1 原始字节，没有改动其中任何数据。

两处边界要写清楚。其一，CBOR 不是 Zotero 仓库里 XML 的原字节，编码由 hayagriva 生成，所以这里能说的是内容未经编辑，不能说逐字节未改编。其二，crate 没有记录归档时点的上游提交；2026-11-17 拿 apa、chicago-author-date、ieee 三个样式与上游 master 对比，rights 原文、许可链接和 id 三项一致，title 和作者列表已经因为上游后来更新而不同（APA 改名，Chicago 换到第 18 版，IEEE 的作者名单多了 Andrew Dunning）。署名因此以嵌入字节里的 `<info>` 为准，不采用上游今天的最新名单。

## 样式清单（81）

“链接”一列原样取自 CSL `<info><link>` 的 rel 与 href。rights 一列的 `CC BY-SA 3.0` 对应上面引的 rights 原文与许可链接。

| # | 文件 | title | CSL id | 作者 / 贡献者 | rights | 链接 |
|---|---|---|---|---|---|---|
| 1 | `alphanumeric.cbor` | Alphanumeric | http://typst.org/csl/alphanumeric | Martin Haug (martin.haug@typst.app)；Laurenz Mädje (laurenz.maedje@typst.app) | MIT OR Apache-2.0 | 无 |
| 2 | `american-anthropological-association.cbor` | American Anthropological Association | http://www.zotero.org/styles/american-anthropological-association | Sebastian Karcher；贡献者：Mark Dingemanse (mark.dingemanse@mpi.nl) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-anthropological-association；documentation：http://www.aaanet.org/publications/style_guide.pdf |
| 3 | `american-chemical-society.cbor` | American Chemical Society | http://www.zotero.org/styles/american-chemical-society | Julian Onions (julian.onions@gmail.com)；贡献者：Ivan Bushmarinov (ib@ineos.ac.ru)；Sebastian Karcher；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-chemical-society；documentation：https://pubs.acs.org/doi/full/10.1021/acsguide.40303；documentation：https://pubs.acs.org/doi/book/10.1021/acsguide |
| 4 | `american-geophysical-union.cbor` | American Geophysical Union | http://www.zotero.org/styles/american-geophysical-union | Julian Onions (julian.onions@gmail.com)；Simon Kornblith (simon@simonster.com)；贡献者：Bruce D'Arcus；Curtis M. Humphrey；Richard Karnesky (karnesky+zotero@gmail.com)；Sebastian Karcher；Brenton M. Wiernik (zotero@wiernik.org) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-geophysical-union；template：http://www.zotero.org/styles/apa；documentation：http://publications.agu.org/brief-guide-agu-style-grammar/ |
| 5 | `american-institute-of-aeronautics-and-astronautics.cbor` | American Institute of Aeronautics and Astronautics | http://www.zotero.org/styles/american-institute-of-aeronautics-and-astronautics | Garrett Foster (garrett.d.foster@gmail.com)；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-institute-of-aeronautics-and-astronautics；template：http://www.zotero.org/styles/ieee-with-url；documentation：https://www.aiaa.org/publications/journals/reference-style-and-format |
| 6 | `american-institute-of-physics.cbor` | American Institute of Physics 4th edition | http://www.zotero.org/styles/american-institute-of-physics | Richard Karnesky (karnesky+zotero@gmail.com)；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-institute-of-physics；documentation：http://www.aip.org/pubservs/style/4thed/toc.html；documentation：https://publishing.aip.org/wp-content/uploads/2021/03/AIP_Style_4thed.pdf |
| 7 | `american-medical-association.cbor` | American Medical Association 11th edition | http://www.zotero.org/styles/american-medical-association | Julian Onions (julian.onions@gmail.com)；贡献者：Christian Pietsch；Daniel W Chan (danwchan@protonmail.com)；Patrick O'Brien (obrienpat86@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-medical-association；template：http://www.zotero.org/styles/american-medical-association-10th-edition；documentation：https://westlibrary.txwes.edu/sites/default/files/pdf/AMACitationStyle.pdf；documentation：https://www.amamanualofstyle.com/fileasset/AMAMOS/aaaAMWA%20presentation%20Nov%202019%20FULL.pdf |
| 8 | `american-meteorological-society.cbor` | American Meteorological Society | http://www.zotero.org/styles/american-meteorological-society | Carl J. Schreck, III (carl.schreck@gmail.com)；贡献者：Rintze Zelle | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-meteorological-society；template：http://www.zotero.org/styles/cold-spring-harbor-laboratory-press；documentation：https://www.ametsoc.org/ams/index.cfm/publications/authors/journal-and-bams-authors/formatting-and-manuscript-components/references/ |
| 9 | `american-physics-society.cbor` | American Physical Society | http://www.zotero.org/styles/american-physics-society | Richard Karnesky (karnesky+zotero@gmail.com)；Brenton M. Wiernik；贡献者：Anna C. Véron | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-physics-society；template：http://www.zotero.org/styles/american-institute-of-physics；documentation：https://journals.aps.org/prl/authors#techformat |
| 10 | `american-physiological-society.cbor` | American Physiological Society | http://www.zotero.org/styles/american-physiological-society | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Sebastian Karcher；Richard Karnesky (karnesky+zotero@gmail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-physiological-society；template：http://www.zotero.org/styles/vancouver；documentation：https://journals.physiology.org/author-info.references |
| 11 | `american-political-science-association.cbor` | American Political Science Association | http://www.zotero.org/styles/american-political-science-association | Julian Onions (julian.onions@gmail.com)；贡献者：Sebastian Karcher；Patrick O'Brien；Aaron Guerra | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-political-science-association；documentation：https://connect.apsanet.org/stylemanual/wp-content/uploads/sites/43/2023/12/Style-Manual-for-Political-Science-December-2023-Revision.pdf |
| 12 | `american-society-for-microbiology.cbor` | American Society for Microbiology | http://www.zotero.org/styles/american-society-for-microbiology | Julian Onions (julian.onions@gmail.com)；贡献者：Rintze Zelle；Richard Karnesky (karnesky+zotero@gmail.com)；Charles Parnot (charles.parnot@gmail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-society-for-microbiology；documentation：https://journals.asm.org/references |
| 13 | `american-society-of-civil-engineers.cbor` | American Society of Civil Engineers | http://www.zotero.org/styles/american-society-of-civil-engineers | Rintze Zelle；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-society-of-civil-engineers；documentation：https://ascelibrary.org/doi/book/10.1061/9780784479018；documentation：https://ascelibrary.org/doi/pdf/10.1061/9780784479018 |
| 14 | `american-society-of-mechanical-engineers.cbor` | American Society of Mechanical Engineers | http://www.zotero.org/styles/american-society-of-mechanical-engineers | Richard Karnesky (karnesky+zotero@gmail.com)；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-society-of-mechanical-engineers；template：http://www.zotero.org/styles/ieee；documentation：https://www.asme.org/publications-submissions/journals/information-for-authors/journal-guidelines/references |
| 15 | `american-sociological-association.cbor` | American Sociological Association 6th/7th edition | http://www.zotero.org/styles/american-sociological-association | Julian Onions (julian.onions@gmail.com)；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/american-sociological-association；documentation：http://owl.english.purdue.edu/owl/resource/583/03/ |
| 16 | `angewandte-chemie.cbor` | Angewandte Chemie International Edition | http://www.zotero.org/styles/angewandte-chemie | Richard Karnesky (karnesky+zotero@gmail.com)；贡献者：Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/angewandte-chemie；documentation：https://onlinelibrary.wiley.com/page/journal/15213773/homepage/notice-to-authors |
| 17 | `annual-reviews-author-date.cbor` | Annual Reviews (author-date) | http://www.zotero.org/styles/annual-reviews-author-date | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Julian Onions (julian.onions@gmail.com)；Rintze Zelle；Sebastian Karcher；Aurimas Vinckevicius (aurimas.dev@gmail.com)；Brenton Wiernik (wiernik@workpsy.ch) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/annual-reviews-author-date；template：http://www.zotero.org/styles/annual-reviews-alphabetical；documentation：http://www.annualreviews.org/page/authors/author-instructions/preparing/handbooks |
| 18 | `annual-reviews.cbor` | Annual Reviews (sorted by order of appearance) | http://www.zotero.org/styles/annual-reviews | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Julian Onions (julian.onions@gmail.com)；Rintze Zelle；Sebastian Karcher；Aurimas Vinckevicius (aurimas.dev@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/annual-reviews；documentation：http://www.annualreviews.org/page/authors/author-instructions/preparing/handbooks |
| 19 | `apa.cbor` | American Psychological Association 7th edition | http://www.zotero.org/styles/apa | Brenton M. Wiernik (zotero@wiernik.org) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/apa；template：http://www.zotero.org/styles/apa-6th-edition；documentation：https://apastyle.apa.org/style-grammar-guidelines/references/examples |
| 20 | `associacao-brasileira-de-normas-tecnicas.cbor` | Associação Brasileira de Normas Técnicas (Português - Brasil) | http://www.zotero.org/styles/associacao-brasileira-de-normas-tecnicas | Juliana Geyna Régis (juliana.regis@ipea.gov.br)；贡献者：Lucas Mation (lucas.mation@ipea.gov.br)；Eduardo Michelotti Bettoni (webtur@ufpr.br)；Paulo Augusto Nascimento (paulo.nascimento@ipea.gov.br)；Iuri Gavronski (iuri at ufrgs dot br)；José Antonio Meira da Rocha (joseantoniorocha@gmail.com)；Mario José (gnumario [at-mark] gmail [dot-mark] com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/associacao-brasileira-de-normas-tecnicas；documentation：https://forums.zotero.org/discussion/22148/how-to-apply-disambiguation-in-citation-just-when-works-of-different-authors-are-in-the-same-year/?Focus=147094#Comment_147094 |
| 21 | `association-for-computing-machinery.cbor` | Association for Computing Machinery | http://www.zotero.org/styles/association-for-computing-machinery | Patrick O'Brien (obrienpat86@gmail.com)；贡献者：Junliang Hu (vtta0124@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/association-for-computing-machinery；template：http://www.zotero.org/styles/acm-sigchi-proceedings；documentation：https://www.acm.org/publications/authors/reference-formatting |
| 22 | `biomed-central.cbor` | BioMed Central | http://www.zotero.org/styles/biomed-central | Robert M Flight (rflight79@gmail.com)；贡献者：Sebastian Karcher；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/biomed-central；documentation：http://bmcbioinformatics.biomedcentral.com/submission-guidelines/preparing-your-manuscript/research-article |
| 23 | `bmj.cbor` | BMJ | http://www.zotero.org/styles/bmj | Sebastian Karcher；贡献者：Sean Takats (stakats@gmu.edu)；Michael Berkowitz (mberkowi@gmu.edu)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/bmj；documentation：http://group.bmj.com/products/journals/instructions-for-authors/formatting#references；documentation：https://authors.bmj.com/writing-and-formatting/formatting-your-paper/ |
| 24 | `bristol-university-press.cbor` | Bristol University Press | http://www.zotero.org/styles/bristol-university-press | Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/bristol-university-press；template：http://www.zotero.org/styles/harvard-university-of-birmingham；documentation：https://bristoluniversitypressdigital.com/view/journals/evp/evp-overview.xml?tab_body=instructions-for-authors |
| 25 | `cell.cbor` | Cell | http://www.zotero.org/styles/cell | Adam Mark (a.mark@uoguelph.ca)；贡献者：Julian Onions (julian.onions@gmail.com)；Aurimas Vinckevicius (aurimas.dev@gmail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/cell；documentation：https://www.cell.com/cell/authors |
| 26 | `chicago-author-date.cbor` | Chicago Manual of Style 17th edition (author-date) | http://www.zotero.org/styles/chicago-author-date | Julian Onions (julian.onions@gmail.com)；贡献者：Sebastian Karcher；Richard Karnesky (karnesky+zotero@gmail.com)；Andrew Dunning；Matthew Roth (matthew.g.roth@yale.edu)；Brenton M. Wiernik；Zeping Lee (zepinglee@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/chicago-author-date；documentation：http://www.chicagomanualofstyle.org/tools_citationguide.html |
| 27 | `chicago-fullnote-bibliography.cbor` | Chicago Manual of Style 17th edition (full note) | http://www.zotero.org/styles/chicago-fullnote-bibliography | Julian Onions (julian.onions@gmail.com)；贡献者：Simon Kornblith (simon@simonster.com)；Elena Razlogova (elena.razlogova@gmail.com)；Frank Bennett (biercenator@gmail.com)；Andrew Dunning；Sebastian Karcher；Brenton M. Wiernik | CC BY-SA 3.0 | self：http://www.zotero.org/styles/chicago-fullnote-bibliography；documentation：http://www.chicagomanualofstyle.org/tools_citationguide.html |
| 28 | `chicago-note-bibliography.cbor` | Chicago Manual of Style 17th edition (note) | http://www.zotero.org/styles/chicago-note-bibliography | Julian Onions (julian.onions@gmail.com)；贡献者：Simon Kornblith (simon@simonster.com)；Elena Razlogova (elena.razlogova@gmail.com)；Frank Bennett (biercenator@gmail.com)；Andrew Dunning；Sebastian Karcher；Brenton M. Wiernik | CC BY-SA 3.0 | self：http://www.zotero.org/styles/chicago-note-bibliography；documentation：http://www.chicagomanualofstyle.org/tools_citationguide.html |
| 29 | `china-national-standard-gb-t-7714-2015-author-date.cbor` | China National Standard GB/T 7714-2015 (author-date, 中文) | http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-author-date | 牛耕田 (buffalo_d@163.com)；贡献者：Zeping Lee (zepinglee@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-author-date；template：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-numeric；documentation：https://std.samr.gov.cn/gb/search/gbDetailed?id=71F772D8055ED3A7E05397BE0A0AB82A |
| 30 | `china-national-standard-gb-t-7714-2015-note.cbor` | China National Standard GB/T 7714-2015 (note, 中文) | http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-note | 牛耕田 (buffalo_d@163.com)；贡献者：Zeping Lee (zepinglee@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-note；template：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-numeric；documentation：https://std.samr.gov.cn/gb/search/gbDetailed?id=71F772D8055ED3A7E05397BE0A0AB82A |
| 31 | `china-national-standard-gb-t-7714-2015-numeric.cbor` | China National Standard GB/T 7714-2015 (numeric, 中文) | http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-numeric | 牛耕田 (buffalo_d@163.com)；贡献者：Zeping Lee (zepinglee@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-numeric；documentation：https://std.samr.gov.cn/gb/search/gbDetailed?id=71F772D8055ED3A7E05397BE0A0AB82A |
| 32 | `chinese-gb7714-2005-numeric.cbor` | China National Standard GB/T 7714-2005 (numeric, 中文) | http://www.zotero.org/styles/chinese-gb7714-2005-numeric | heromyth (zxpmyth@yahoo.com.cn)；贡献者：Zeping Lee (zepinglee@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/chinese-gb7714-2005-numeric；template：http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-numeric；documentation：https://std.samr.gov.cn/gb/search/gbDetailed?id=71F772D78562D3A7E05397BE0A0AB82A |
| 33 | `copernicus-publications.cbor` | Copernicus Publications | http://www.zotero.org/styles/copernicus-publications | Julian Onions (julian.onions@gmail.com)；贡献者：Didier Voisin；Patrick O'Brien；Johannes Wagner (johannes.wagner@copernicus.org) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/copernicus-publications；documentation：https://publications.copernicus.org/for_authors/manuscript_preparation.html |
| 34 | `council-of-science-editors-author-date.cbor` | Council of Science Editors, Name-Year (author-date) | http://www.zotero.org/styles/council-of-science-editors-author-date | Julian Onions (julian.onions@gmail.com)；贡献者：Patrick O'Brien (obrienpat86@gmail.com)；Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/council-of-science-editors-author-date；documentation：http://library.osu.edu/sites/guides/csegd.php |
| 35 | `council-of-science-editors-brackets.cbor` | Council of Science Editors, Citation-Sequence (numeric, brackets) | http://www.zotero.org/styles/council-of-science-editors-brackets | Pavel Giverts | CC BY-SA 3.0 | self：http://www.zotero.org/styles/council-of-science-editors-brackets；template：http://www.zotero.org/styles/council-of-science-editors-brackets；documentation：http://www.scientificstyleandformat.org/Tools/SSF-Citation-Quick-Guide.html |
| 36 | `current-opinion.cbor` | Current Opinion journals | http://www.zotero.org/styles/current-opinion | David M. Kaplan (david.kaplan@ird.fr) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/current-opinion；documentation：http://www.elsevier.com/journals/current-opinion-in-biotechnology/0958-1669/guide-for-authors |
| 37 | `deutsche-gesellschaft-fur-psychologie.cbor` | Deutsche Gesellschaft für Psychologie 5. Auflage (Deutsch) | http://www.zotero.org/styles/deutsche-gesellschaft-fur-psychologie | Daniel Hirsbrunner (dhirsbrunner@gmx.ch)；贡献者：Michael Zaugg；Patrick O'Brien；Tobias Stocker (tobistocker@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/deutsche-gesellschaft-fur-psychologie；documentation：https://github.com/citation-style-language/styles/pull/432；documentation：https://doi.org/10.1026/02954-000 |
| 38 | `deutsche-sprache.cbor` | Deutsche Sprache (Deutsch) | http://www.zotero.org/styles/deutsche-sprache | Philipp Zumstein | CC BY-SA 3.0 | self：http://www.zotero.org/styles/deutsche-sprache；documentation：http://pub.ids-mannheim.de/laufend/deusprach/hinweise.pdf |
| 39 | `elsevier-harvard.cbor` | Elsevier - Harvard (with titles) | http://www.zotero.org/styles/elsevier-harvard | David Kaplan (david.kaplan@ird.fr)；贡献者：Simon Kornblith (simon@simonster.com)；Bruce D'Arcus；Curtis M. Humphrey；Richard Karnesky (karnesky+zotero@gmail.com)；Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/elsevier-harvard；template：http://www.zotero.org/styles/ecology-letters；documentation：http://www.elsevier.com/journals/biological-conservation/0006-3207/guide-for-authors#68000 |
| 40 | `elsevier-vancouver.cbor` | Elsevier - Vancouver | http://www.zotero.org/styles/elsevier-vancouver | Richard Karnesky (karnesky+zotero@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/elsevier-vancouver；documentation：http://www.elsevier.com/journals/energy/0360-5442/guide-for-authors#68000 |
| 41 | `elsevier-with-titles.cbor` | Elsevier (numeric, with titles) | http://www.zotero.org/styles/elsevier-with-titles | Richard Karnesky (karnesky+zotero@gmail.com)；贡献者：Rintze Zelle | CC BY-SA 3.0 | self：http://www.zotero.org/styles/elsevier-with-titles；template：http://www.zotero.org/styles/elsevier-without-titles；documentation：http://www.elsevier.com/journals/journal-of-hazardous-materials/0304-3894/guide-for-authors#68001 |
| 42 | `frontiers.cbor` | Frontiers journals | http://www.zotero.org/styles/frontiers | Sebastian Karcher；贡献者：Julian Onions (julian.onions@gmail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/frontiers；documentation：https://www.frontiersin.org/guidelines/author-guidelines |
| 43 | `future-medicine.cbor` | Future Medicine journals | http://www.zotero.org/styles/future-medicine | Patrick O'Bien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/future-medicine；template：http://www.zotero.org/styles/journal-of-applied-pharmaceutical-research；documentation：https://www.futuremedicine.com/authorguide/preparingyourarticle；documentation：https://www.futuremedicine.com/pb-assets/Future-Medicine-Author-Guidelines-1585216135307.pdf |
| 44 | `future-science-group.cbor` | Future Science Group | http://www.zotero.org/styles/future-science-group | Sebastian Karcher；贡献者：Sean Takats (stakats@gmu.edu)；Michael Berkowitz (mberkowi@gmu.edu)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/future-science-group；documentation：https://www.futuremedicine.com/pb-assets/Nanomedicine%20Author%20Guidelines-1540302236583.pdf |
| 45 | `gost-r-7-0-5-2008-numeric.cbor` | Russian GOST R 7.0.5-2008 (numeric) | http://www.zotero.org/styles/gost-r-7-0-5-2008-numeric | Yurkin Maxim (yurkin@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/gost-r-7-0-5-2008-numeric；documentation：http://protect.gost.ru/document.aspx?control=7&id=173511 |
| 46 | `harvard-cite-them-right.cbor` | Cite Them Right 12th edition - Harvard | http://www.zotero.org/styles/harvard-cite-them-right | Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/harvard-cite-them-right；template：http://www.zotero.org/styles/harvard-cite-them-right-11th-edition；documentation：http://www.citethemrightonline.com/ |
| 47 | `ieee.cbor` | IEEE | http://www.zotero.org/styles/ieee | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Julian Onions (julian.onions@gmail.com)；Rintze Zelle；Stephen Frank；Sebastian Karcher；Giuseppe Silano (g.silano89@gmail.com)；Patrick O'Brien；Brenton M. Wiernik；Oliver Couch (oliver.couch@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/ieee；documentation：http://journals.ieeeauthorcenter.ieee.org/wp-content/uploads/sites/7/IEEE_Reference_Guide.pdf；documentation：https://journals.ieeeauthorcenter.ieee.org/your-role-in-article-production/ieee-editorial-style-manual/ |
| 48 | `institute-of-physics-numeric.cbor` | Institute of Physics (numeric) | http://www.zotero.org/styles/institute-of-physics-numeric | Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/institute-of-physics-numeric；documentation：http://authors.iop.org/atom/help.nsf/7765E7F03B07DE5080257020002E4D9B/$File/IOPWordGuidelines.pdf |
| 49 | `iso690-author-date-en.cbor` | ISO-690 (author-date, English) | http://www.zotero.org/styles/iso690-author-date-en | Laure Mellifluo (laure.melli@gmail.com)；Raphael Grolimund (grolimur@protonmail.ch)；Michel Hardegger (hardegger@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/iso690-author-date-en；documentation：https://forums.zotero.org/discussion/20342；documentation：http://www.iso.org/iso/catalogue_detail.htm?csnumber=43320 |
| 50 | `iso690-numeric-en.cbor` | ISO-690 (numeric, English) | http://www.zotero.org/styles/iso690-numeric-en | Laure Mellifluo (laure.melli@gmail.com)；Raphael Grolimund (raphael.grolimund@epfl.ch)；Michel Hardegger (hardegger@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/iso690-numeric-en；documentation：https://forums.zotero.org/discussion/20342 |
| 51 | `karger-journals.cbor` | Karger journals | http://www.zotero.org/styles/karger-journals | Sebastian Karcher；贡献者：Sean Takats (stakats@gmu.edu)；Michael Berkowitz (mberkowi@gmu.edu)；Patrick O'Brien (citationstyler@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/karger-journals；documentation：http://www.karger.com/Journal/Guidelines/223832#05 |
| 52 | `mary-ann-liebert-vancouver.cbor` | Mary Ann Liebert - Vancouver | http://www.zotero.org/styles/mary-ann-liebert-vancouver | Patrick O'Brien (obrienpat86@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/mary-ann-liebert-vancouver；template：http://www.zotero.org/styles/mary-ann-liebert-harvard；documentation：https://home.liebertpub.com/authors/writing-guidelines/151 |
| 53 | `modern-humanities-research-association.cbor` | Modern Humanities Research Association 4th edition (note with bibliography) | http://www.zotero.org/styles/modern-humanities-research-association | Rintze Zelle；贡献者：Sebastian Karcher；Andrew Dunning；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/modern-humanities-research-association；documentation：http://www.mhra.org.uk/Publications/Books/StyleGuide/download.shtml |
| 54 | `modern-language-association-8th-edition.cbor` | Modern Language Association 8th edition | http://www.zotero.org/styles/modern-language-association-8th-edition | Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/modern-language-association-8th-edition；documentation：http://style.mla.org |
| 55 | `modern-language-association.cbor` | Modern Language Association 9th edition | http://www.zotero.org/styles/modern-language-association | Sebastian Karcher；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/modern-language-association；documentation：http://style.mla.org |
| 56 | `multidisciplinary-digital-publishing-institute.cbor` | Multidisciplinary Digital Publishing Institute | http://www.zotero.org/styles/multidisciplinary-digital-publishing-institute | Sebastian Karcher；贡献者：Patrick O'Brien；Johan van der Molen Moris；Szilárd Enyedi | CC BY-SA 3.0 | self：http://www.zotero.org/styles/multidisciplinary-digital-publishing-institute；template：http://www.zotero.org/styles/american-chemical-society；documentation：http://www.mdpi.com/authors/references |
| 57 | `nature.cbor` | Nature | http://www.zotero.org/styles/nature | Michael Berkowitz (mberkowi@gmu.edu) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/nature；documentation：http://www.nature.com/nature/authors/gta/index.html#a5.4；documentation：http://www.nature.com/srep/publish/guidelines#references |
| 58 | `pensoft-journals.cbor` | Pensoft Journals | http://www.zotero.org/styles/pensoft-journals | Brian Stucky (stuckyb@colorado.edu)；Teodor Georgiev (t.georgiev@pensoft.net) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/pensoft-journals；template：http://www.zotero.org/styles/zootaxa；documentation：https://zookeys.pensoft.net/about#CitationsandReferences |
| 59 | `plos.cbor` | Public Library of Science | http://www.zotero.org/styles/plos | Sebastian Karcher；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/plos；template：http://www.zotero.org/styles/vancouver；documentation：http://www.plosone.org/static/guidelines#references |
| 60 | `royal-society-of-chemistry.cbor` | Royal Society of Chemistry | http://www.zotero.org/styles/royal-society-of-chemistry | Julian Onions (julian.onions@gmail.com)；贡献者：Ivan Bushmarinov (ib@ineos.ac.ru)；Steven R. Kirk (steven.kirk@cantab.net)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/royal-society-of-chemistry；documentation：http://www.rsc.org/learn-chemistry/resource/download/res00001664/cmp00004956/pdf；documentation：http://www.rsc.org/journals-books-databases/journal-authors-reviewers/prepare-your-article/#format-layout |
| 61 | `sage-vancouver.cbor` | SAGE - Vancouver | http://www.zotero.org/styles/sage-vancouver | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Sean Takats (stakats@gmu.edu)；Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/sage-vancouver；documentation：http://www.uk.sagepub.com/repository/binaries/pdf/SAGE_Vancouver_reference_style.pdf |
| 62 | `sist02.cbor` | SIST02 (日本語) | http://www.zotero.org/styles/sist02 | Shoji Takahashi (s.takahashi@elsevier.com)；贡献者：Eriko Amano | CC BY-SA 3.0 | self：http://www.zotero.org/styles/sist02；documentation：http://sti.jst.go.jp/sist/handbook/sist02_2007/main.htm |
| 63 | `spie-journals.cbor` | SPIE journals | http://www.zotero.org/styles/spie-journals | Yurkin Maxim (yurkin@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/spie-journals；documentation：http://spie.org/x85036.xml |
| 64 | `springer-basic-author-date.cbor` | Springer - Basic (author-date) | http://www.zotero.org/styles/springer-basic-author-date | Jens Allmer (jens@allmer.de)；贡献者：Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-basic-author-date；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/instruct-authors-e.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/manuscript-guidelines-1.0.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 65 | `springer-basic-brackets.cbor` | Springer - Basic (numeric, brackets) | http://www.zotero.org/styles/springer-basic-brackets | Charles Parnot (charles.parnot@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-basic-brackets；template：http://www.zotero.org/styles/springer-basic-author-date；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/instruct-authors-e.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/manuscript-guidelines-1.0.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 66 | `springer-fachzeitschriften-medizin-psychologie.cbor` | Springer - Fachzeitschriften Medizin Psychologie (Deutsch) | http://www.zotero.org/styles/springer-fachzeitschriften-medizin-psychologie | Philipp Zumstein | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-fachzeitschriften-medizin-psychologie；template：http://www.zotero.org/styles/springer-basic-brackets-no-et-al-alphabetical；documentation：http://static.springer.com/sgw/documents/135255/application/pdf/Musterbeitrag_Uebersichten_Leitthema_Schwerpunkt.pdf；documentation：http://static.springer.com/sgw/documents/69331/application/pdf/Leitfaden_Uebersichten_Leitthemen_Schwerpunkt.pdf |
| 67 | `springer-humanities-author-date.cbor` | Springer - Humanities (author-date) | http://www.zotero.org/styles/springer-humanities-author-date | Sebastian Karcher；贡献者：Julian Onions (julian.onions@gmail.com)；Richard Karnesky (karnesky+zotero@gmail.com)；Charles Parnot (charles.parnot@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-humanities-author-date；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 68 | `springer-lecture-notes-in-computer-science.cbor` | Springer - Lecture Notes in Computer Science | http://www.zotero.org/styles/springer-lecture-notes-in-computer-science | Ammar Memari (memari@wi-ol.de)；贡献者：Mikko Ronkko | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-lecture-notes-in-computer-science；documentation：http://www.springer.com/computer/lncs?SGWID=0-164-6-793341-0 |
| 69 | `springer-mathphys-brackets.cbor` | Springer - MathPhys (numeric, brackets) | http://www.zotero.org/styles/springer-mathphys-brackets | Charles Parnot (charles.parnot@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-mathphys-brackets；template：http://www.zotero.org/styles/springer-lecture-notes-in-computer-science；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/manuscript-guidelines-1.0.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 70 | `springer-socpsych-author-date.cbor` | Springer - SocPsych (author-date) | http://www.zotero.org/styles/springer-socpsych-author-date | Charles Parnot (charles.parnot@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-socpsych-author-date；template：http://www.zotero.org/styles/apa；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/instruct-authors-e.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/manuscript-guidelines-1.0.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 71 | `springer-vancouver-brackets.cbor` | Springer - Vancouver (brackets) | http://www.zotero.org/styles/springer-vancouver-brackets | Charles Parnot (charles.parnot@gmail.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/springer-vancouver-brackets；template：http://www.zotero.org/styles/vancouver；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/manuscript-guidelines-1.0.pdf；documentation：http://www.springer.com/cda/content/document/cda_downloaddocument/Key_Style_Points_1.0.pdf |
| 72 | `taylor-and-francis-chicago-author-date.cbor` | Taylor & Francis - Chicago Manual of Style (author-date) | http://www.zotero.org/styles/taylor-and-francis-chicago-author-date | Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/taylor-and-francis-chicago-author-date；template：http://www.zotero.org/styles/chicago-author-date；documentation：http://www.tandf.co.uk/journals/authors/style/reference/tf_ChicagoAD.pdf |
| 73 | `taylor-and-francis-national-library-of-medicine.cbor` | Taylor & Francis - National Library of Medicine | http://www.zotero.org/styles/taylor-and-francis-national-library-of-medicine | Sebastian Karcher；贡献者：Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/taylor-and-francis-national-library-of-medicine；template：http://www.zotero.org/styles/vancouver-brackets；documentation：https://files.taylorandfrancis.com/tf_NLM.pdf |
| 74 | `the-institution-of-engineering-and-technology.cbor` | The Institution of Engineering and Technology | http://www.zotero.org/styles/the-institution-of-engineering-and-technology | Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/the-institution-of-engineering-and-technology；template：http://www.zotero.org/styles/acta-polytechnica；documentation：http://digital-library.theiet.org/journals/author-guide |
| 75 | `the-lancet.cbor` | The Lancet | http://www.zotero.org/styles/the-lancet | Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/the-lancet；template：http://www.zotero.org/styles/bmj；documentation：http://download.thelancet.com/flatcontentassets/authors/lancet-information-for-authors.pdf |
| 76 | `thieme-german.cbor` | Thieme-German (Deutsch) | http://www.zotero.org/styles/thieme-german | Sebastian Karcher；贡献者：Michael Berkowitz (mberkowi@gmu.edu)；Sean Takats (stakats@gmu.edu)；Christoph Mann (rounzli@googlemail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/thieme-german；documentation：http://www.thieme.de/de/autorenlounge/fuer-zeitschriftenautoren-1789.htm |
| 77 | `trends-journals.cbor` | Trends journals | http://www.zotero.org/styles/trends-journals | Adam Zeilinger (arzeilinger@gmail.com)；贡献者：Julian Onions (julian.onions@gmail.com)；Rintze Zelle；Stephen Frank；Michael Berkowitz (mberkowi@gmu.edu)；Thomas Kluyver (takowl@gmail.com)；Patrick O'Brien | CC BY-SA 3.0 | self：http://www.zotero.org/styles/trends-journals；documentation：http://www.cell.com/trends/ecology-evolution/authors；documentation：http://www.cell.com/cellpress/trends |
| 78 | `turabian-author-date.cbor` | Turabian 9th edition (author-date) | http://www.zotero.org/styles/turabian-author-date | Tony Chuang (zcchuang@tiu.edu)；贡献者：J. David Stark (david@jdavidstark.com) | CC BY-SA 3.0 | self：http://www.zotero.org/styles/turabian-author-date；template：http://www.zotero.org/styles/chicago-author-date；documentation：http://www.chicagomanualofstyle.org/tools_citationguide.html |
| 79 | `turabian-fullnote-bibliography-8th-edition.cbor` | Turabian 8th edition (full note) | http://www.zotero.org/styles/turabian-fullnote-bibliography-8th-edition | Elena Razlogova (elena.razlogova@gmail.com)；贡献者：Sebastian Karcher；Brenton M. Wiernik | CC BY-SA 3.0 | self：http://www.zotero.org/styles/turabian-fullnote-bibliography-8th-edition；documentation：http://www.press.uchicago.edu/books/turabian/turabian_citationguide.html |
| 80 | `vancouver-superscript.cbor` | Vancouver (superscript) | http://www.zotero.org/styles/vancouver-superscript | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Sean Takats (stakats@gmu.edu)；Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/vancouver-superscript；documentation：http://www.nlm.nih.gov/bsd/uniform_requirements.html |
| 81 | `vancouver.cbor` | Vancouver | http://www.zotero.org/styles/vancouver | Michael Berkowitz (mberkowi@gmu.edu)；贡献者：Sean Takats (stakats@gmu.edu)；Sebastian Karcher | CC BY-SA 3.0 | self：http://www.zotero.org/styles/vancouver；documentation：http://www.nlm.nih.gov/bsd/uniform_requirements.html |

## locale 清单（56）

locale 的 `<info>` 含 translator、rights 与 updated（56/56 都有 updated），没有 link 字段，所以下表不列链接。

| # | 语言 | 文件 | 译者 | rights |
|---|---|---|---|---|
| 1 | af-ZA | `af-ZA.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 2 | ar | `ar.cbor` | abdealikhurrum；Dr. Ayman Saleh | CC BY-SA 3.0 |
| 3 | bg-BG | `bg-BG.cbor` | Valeriya Simeonova (simeonova@fmi.uni-sofia.bg) | CC BY-SA 3.0 |
| 4 | ca-AD | `ca-AD.cbor` | anidal；javimat | CC BY-SA 3.0 |
| 5 | cs-CZ | `cs-CZ.cbor` | nosaal；Andrew Dunning；libora；Michal Hoftich | CC BY-SA 3.0 |
| 6 | cy-GB | `cy-GB.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 7 | da-DK | `da-DK.cbor` | Niels Erik Wille；Jonas Nyrup；hafnius | CC BY-SA 3.0 |
| 8 | de-AT | `de-AT.cbor` | Till A. Heilmann；Georg Duffner；Sebastian Karcher；Sylvester Keil；jakov；Frank Bennett；Patrick O'Brien；Nicolas Chachereau | CC BY-SA 3.0 |
| 9 | de-CH | `de-CH.cbor` | Till A. Heilmann；Sylvester Keil；jakov；Sebastian Karcher；Patrick O'Brien；Nicolas Chachereau | CC BY-SA 3.0 |
| 10 | de-DE | `de-DE.cbor` | Till A. Heilmann；Ulrich；Rintze M. Zelle；Sebastian Karcher；jakov；Patrick O'Brien；Nicolas Chachereau | CC BY-SA 3.0 |
| 11 | el-GR | `el-GR.cbor` | thanasis57；dimtamb；Patrick O'Brien | CC BY-SA 3.0 |
| 12 | en-GB | `en-GB.cbor` | Andrew Dunning；Sebastian Karcher；Rintze M. Zelle | CC BY-SA 3.0 |
| 13 | en-US | `en-US.cbor` | Andrew Dunning；Sebastian Karcher；Rintze M. Zelle；Denis Meier；Brenton M. Wiernik | CC BY-SA 3.0 |
| 14 | es-CL | `es-CL.cbor` | Scott Sadowsky | CC BY-SA 3.0 |
| 15 | es-ES | `es-ES.cbor` | javimat | CC BY-SA 3.0 |
| 16 | es-MX | `es-MX.cbor` | Juan Ignacio Flores Salgado | CC BY-SA 3.0 |
| 17 | et-EE | `et-EE.cbor` | Andrew Dunning | CC BY-SA 3.0 |
| 18 | eu | `eu.cbor` | Amaraun；Miren BZ | CC BY-SA 3.0 |
| 19 | fa-IR | `fa-IR.cbor` | Hamed Heydari；abdealikhurrum | CC BY-SA 3.0 |
| 20 | fi-FI | `fi-FI.cbor` | Janne Huovari；snissine；villelahtinen；Juhana Venäläinen；Tuomas Hietala | CC BY-SA 3.0 |
| 21 | fr-CA | `fr-CA.cbor` | Grégoire Colly | CC BY-SA 3.0 |
| 22 | fr-FR | `fr-FR.cbor` | Grégoire Colly；Collectif Zotero francophone | CC BY-SA 3.0 |
| 23 | gl-ES | `gl-ES.cbor` | Manuel Magán | CC BY-SA 3.0 |
| 24 | he-IL | `he-IL.cbor` | roypeled1 | CC BY-SA 3.0 |
| 25 | hi-IN | `hi-IN.cbor` | Neha Srivastava (neha-srivastava@outlook.com) | CC BY-SA 3.0 |
| 26 | hr-HR | `hr-HR.cbor` | tvrbanec | CC BY-SA 3.0 |
| 27 | hu-HU | `hu-HU.cbor` | Miklos Vajna | CC BY-SA 3.0 |
| 28 | id-ID | `id-ID.cbor` | faizhabibullah；Deden Habibi；xbypass | CC BY-SA 3.0 |
| 29 | is-IS | `is-IS.cbor` | dadamaster；styrmirm | CC BY-SA 3.0 |
| 30 | it-IT | `it-IT.cbor` | Filippo Vomiero (filippo.vomiero@unipd.it) | CC BY-SA 3.0 |
| 31 | ja-JP | `ja-JP.cbor` | Shoji Takahashi；cmplstofB | CC BY-SA 3.0 |
| 32 | km-KH | `km-KH.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 33 | ko-KR | `ko-KR.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 34 | la | `la.cbor` | Andrew Dunning | CC BY-SA 3.0 |
| 35 | lt-LT | `lt-LT.cbor` | Valdemaras Klumbys | CC BY-SA 3.0 |
| 36 | lv-LV | `lv-LV.cbor` | Andris Lupgins | CC BY-SA 3.0 |
| 37 | mn-MN | `mn-MN.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 38 | nb-NO | `nb-NO.cbor` | Guttorm Flatabø | CC BY-SA 3.0 |
| 39 | nl-NL | `nl-NL.cbor` | Rintze M. Zelle | CC BY-SA 3.0 |
| 40 | nn-NO | `nn-NO.cbor` | Guttorm Flatabø | CC BY-SA 3.0 |
| 41 | pa-PK | `pa-PK.cbor` | عثمان | CC BY-SA 3.0 |
| 42 | pl-PL | `pl-PL.cbor` | pAo；Michal；Pendzoncymisio | CC BY-SA 3.0 |
| 43 | pt-BR | `pt-BR.cbor` | José Antonio Meira da Rocha；Meira da Rocha；Renato Cirino | CC BY-SA 3.0 |
| 44 | pt-PT | `pt-PT.cbor` | Jonadabe PT | CC BY-SA 3.0 |
| 45 | ro-RO | `ro-RO.cbor` | Nicolae Turcan (nturcan@gmail.com)；Alin Andrei Bălașa (alin.andrei.balasa@blsalin.dev) | CC BY-SA 3.0 |
| 46 | ru-RU | `ru-RU.cbor` | Alexei Kouprianov (alexei.kouprianov@gmail.com) | CC BY-SA 3.0 |
| 47 | sk-SK | `sk-SK.cbor` | Tomáš Ferianc；kohafan | CC BY-SA 3.0 |
| 48 | sl-SI | `sl-SI.cbor` | Kristof Ostir；ratek1 | CC BY-SA 3.0 |
| 49 | sr-RS | `sr-RS.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 50 | sv-SE | `sv-SE.cbor` | torfeur；Sylvester Keil；Sebastian Karcher；Ulf Harnhammar | CC BY-SA 3.0 |
| 51 | th-TH | `th-TH.cbor` | Dusit Laohasinnarong | CC BY-SA 3.0 |
| 52 | tr-TR | `tr-TR.cbor` | ekizyener；Binici；cengiza；Muhammet Tarakçı (muhammettarakci@gmail.com) | CC BY-SA 3.0 |
| 53 | uk-UA | `uk-UA.cbor` | （原文无 `<translator>`） | CC BY-SA 3.0 |
| 54 | vi-VN | `vi-VN.cbor` | dowens76 | CC BY-SA 3.0 |
| 55 | zh-CN | `zh-CN.cbor` | rongls；sati-bodhi；Heromyth | CC BY-SA 3.0 |
| 56 | zh-TW | `zh-TW.cbor` | sati-bodhi | CC BY-SA 3.0 |

## 缺失与无法确认的字段

- `archive/styles/alphanumeric.cbor` 没有 link、没有 rights 的许可链接、没有 updated 字段。它是 hayagriva 自带样式，不在 Zotero 的样式集里。
- 7 个 locale 没有 `<translator>`：af-ZA、cy-GB、km-KH、ko-KR、mn-MN、sr-RS、uk-UA。原文没有，这里不补。
- 每个作者通常只有 name，部分带 email；**另有 49 位署名者带 uri**（81 个样式里 45 位、56 个 locale 里 4 位），这些 uri 由来源提供，按 CC BY-SA 3.0 §4(c) 一并列在文末附录。contributor 字段在 81 个样式里 55 个非空，已并入上表“作者 / 贡献者”一列。
- 全部 56 个 locale 都没有 link 字段（56/56 个为空）。
- 上游在归档时用的是哪次提交没有记录，无法逐条给出固定的上游提交号。可用 `updated` 字段判断该条目在上游的最后修改时间，见 SOURCE.json 的 entries。
- 这份清单能证明的是这些字节确实编进了编译器 WASM，且条目元数据与 crate 内 archive 数据一致。它不构成 CC BY-SA 3.0 与 GPL-3.0-only 的兼容性结论，那部分由 OBL-14 的发布者决定和独立复核处理。

## 复现

```
Invoke-WebRequest -Uri https://static.crates.io/crates/hayagriva/hayagriva-0.8.1.crate -OutFile hayagriva-0.8.1.crate
tar -xzf hayagriva-0.8.1.crate
# archive/styles/*.cbor 和 archive/locales/*.cbor 是 CBOR map；解码后取 info 键
```

SOURCE.json 里有 crate 内每个 archive 成员的字节数和 SHA-256，重建 crate 后可以逐条核对。解码用的脚本是临时工具，放在仓库外的 `tmp/e602-csl/`，不随包分发。

## 附录：署名者 URI（49）

CC BY-SA 3.0 §4(c) 要求署名时保留来源提供的 creator URI。下表逐条列出 crate 内 archive 数据里带 uri 的署名者，原文照录，未做改写。
机器可读副本见 [SOURCE.json](SOURCE.json) 的 `personUris`。

本附录是 **49 条署名者条目**：同一个人可以在多个样式中出现，因此 49 条对应 **20 个不同姓名串**、**19 个不同 URI**（`Rintze Zelle` 与 `Rintze M. Zelle` 两条姓名共用同一 URI，故按 URI 去重少 1）。正文的「45 位 / 4 位」与之同口径，指条目数而非自然人数。

| # | 范围 | 文件 | 角色 | 署名者 | uri |
|---|---|---|---|---|---|
| 1 | locale | `bg-BG.cbor` | translator | Valeriya Simeonova | <http://www.mendeley.com/profiles/valeriya-simeonova/> |
| 2 | locale | `es-CL.cbor` | translator | Scott Sadowsky | <http://sadowsky.cl/> |
| 3 | locale | `es-MX.cbor` | translator | Juan Ignacio Flores Salgado | <https://www.mendeley.com/profiles/juan-ignacio-flores-salgado/> |
| 4 | locale | `nl-NL.cbor` | translator | Rintze M. Zelle | <http://twitter.com/rintzezelle> |
| 5 | style | `american-geophysical-union.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 6 | style | `american-institute-of-aeronautics-and-astronautics.cbor` | author | Garrett Foster | <http://sdoresearch.com> |
| 7 | style | `american-institute-of-physics.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 8 | style | `american-medical-association.cbor` | contributor | Christian Pietsch | <http://purl.org/net/pietsch> |
| 9 | style | `american-meteorological-society.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 10 | style | `american-physics-society.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 11 | style | `american-physiological-society.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 12 | style | `american-society-for-microbiology.cbor` | contributor | Charles Parnot | <http://twitter.com/cparnot> |
| 13 | style | `american-society-for-microbiology.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 14 | style | `american-society-for-microbiology.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 15 | style | `american-society-of-civil-engineers.cbor` | author | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 16 | style | `american-society-of-mechanical-engineers.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 17 | style | `angewandte-chemie.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 18 | style | `annual-reviews-author-date.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 19 | style | `annual-reviews.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 20 | style | `associacao-brasileira-de-normas-tecnicas.cbor` | contributor | José Antonio Meira da Rocha | <http://meiradarocha.jor.br> |
| 21 | style | `chicago-author-date.cbor` | contributor | Andrew Dunning | <https://orcid.org/0000-0003-0464-5036> |
| 22 | style | `chicago-author-date.cbor` | contributor | Matthew Roth | <https://orcid.org/0000-0001-7902-6331> |
| 23 | style | `chicago-author-date.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 24 | style | `chicago-fullnote-bibliography.cbor` | contributor | Andrew Dunning | <https://orcid.org/0000-0003-0464-5036> |
| 25 | style | `chicago-note-bibliography.cbor` | contributor | Andrew Dunning | <https://orcid.org/0000-0003-0464-5036> |
| 26 | style | `elsevier-harvard.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 27 | style | `elsevier-vancouver.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 28 | style | `elsevier-with-titles.cbor` | author | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 29 | style | `elsevier-with-titles.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 30 | style | `gost-r-7-0-5-2008-numeric.cbor` | author | Yurkin Maxim | <http://sites.google.com/site/yurkin/> |
| 31 | style | `ieee.cbor` | contributor | Giuseppe Silano | <http://giuseppesilano.net> |
| 32 | style | `ieee.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 33 | style | `ieee.cbor` | contributor | Stephen Frank | <http://www.zotero.org/sfrank> |
| 34 | style | `modern-humanities-research-association.cbor` | contributor | Andrew Dunning | <https://orcid.org/0000-0003-0464-5036> |
| 35 | style | `modern-humanities-research-association.cbor` | author | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 36 | style | `sist02.cbor` | contributor | Eriko Amano | <http://www.mendeley.com/profiles/eriko-amano/> |
| 37 | style | `sist02.cbor` | author | Shoji Takahashi | <http://www.mendeley.com/profiles/shoji-takahashi3/> |
| 38 | style | `spie-journals.cbor` | author | Yurkin Maxim | <http://sites.google.com/site/yurkin/> |
| 39 | style | `springer-basic-author-date.cbor` | author | Jens Allmer | <http://jens.allmer.de> |
| 40 | style | `springer-basic-brackets.cbor` | author | Charles Parnot | <http://twitter.com/cparnot> |
| 41 | style | `springer-fachzeitschriften-medizin-psychologie.cbor` | author | Philipp Zumstein | <https://github.com/zuphilip> |
| 42 | style | `springer-humanities-author-date.cbor` | contributor | Charles Parnot | <http://twitter.com/cparnot> |
| 43 | style | `springer-humanities-author-date.cbor` | contributor | Richard Karnesky | <http://arc.nucapt.northwestern.edu/Richard_Karnesky> |
| 44 | style | `springer-mathphys-brackets.cbor` | author | Charles Parnot | <http://twitter.com/cparnot> |
| 45 | style | `springer-socpsych-author-date.cbor` | author | Charles Parnot | <http://twitter.com/cparnot> |
| 46 | style | `springer-vancouver-brackets.cbor` | author | Charles Parnot | <http://twitter.com/cparnot> |
| 47 | style | `trends-journals.cbor` | contributor | Rintze Zelle | <http://twitter.com/rintzezelle> |
| 48 | style | `trends-journals.cbor` | contributor | Stephen Frank | <http://www.zotero.org/sfrank> |
| 49 | style | `turabian-author-date.cbor` | contributor | J. David Stark | <https://www.jdavidstark.com/> |
