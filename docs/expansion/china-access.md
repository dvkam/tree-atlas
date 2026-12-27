# Can we request tree inventories in mainland China?

Survey date 27 December 2026. [34-place evidence register](china-register.csv) · [Earlier spatial and source review](china.md)

**There is strong evidence for official heritage-tree records. This check could not establish that most large cities supply a full georeferenced street-tree inventory on request.** Access to an agency's online portal, an account to download a file, an information request and a licence to republish are separate steps. No account was created and no applications were submitted.

## What was checked

The first 19 rows form a defined screen of four direct-administered municipalities and fifteen sub-provincial cities. This is an administrative grouping, not a population ranking. Fifteen other rows are leads, provincial context and separate jurisdictions. We looked for point registers, workbooks, government notices, internal systems, plans and disclosure pages. Each row gives the source, native name, scope, follow-up, check time and a digest of the response when captured. A digest for an HTTP error describes the error body. A failed request or an unverified city leaves existence unknown.

| Evidence within the 19                            | Places                                                                            | What it establishes                                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Catalogue or workbook                             | Beijing, Nanjing                                                                  | Direct evidence of records for a defined subset                                       |
| Changes or existing system                        | Shanghai, Guangzhou                                                               | Tree-level administration, with no verified public point export                       |
| District plan                                     | Shenzhen                                                                          | A listed dataset in Nanshan's 2024 plan. Delivery and city coverage remain unverified |
| Portal, application route or provincial reporting | Tianjin, Wuhan, Xi’an, Qingdao, Jinan                                             | A lead, insufficient evidence of an available municipal dataset                       |
| Unresolved                                        | Chongqing, Chengdu, Hangzhou, Ningbo, Harbin, Changchun, Shenyang, Dalian, Xiamen | Needs local confirmation                                                              |

No city in the screen had a **verified combination** of broad street coverage, individual positions, accessible files and terms permitting distribution through the atlas. This cannot estimate how many departments have private GIS systems. The nine public Hong Kong services are a separate case. Their live counts summed to 450,471 rows, with possible overlaps. Check publisher boundaries and IDs before comparing against existing releases.

## What authorities are required to keep

[State Council Order 800](https://www.gov.cn/gongbao/2025/issue_11866/202502/content_7004053.html), in force 15 March 2025, covers trees at least 100 years old, excluding specified commercial timber stands, and trees of particular significance (Article 2). Articles 9–11 provide for a national census every ten years, supplemental surveys, designation, publication and files. Article 22 calls for a national information platform and submission by competent departments at county level and above. Those provisions do not guarantee a downloadable point layer for ordinary roadside trees.

Under the [government information disclosure regulations](https://www.gov.cn/gongbao/content/2019/content_5386612.htm) Articles 27–29, 33, 36–38, a qualifying applicant can identify specific existing information and request a preferred form of delivery. The ordinary response period where an immediate reply is unavailable is 20 working days, with provision for a notified extension of up to 20 more and special cases. A reply can be a referral, a refusal or a statement that the record is not held. Authorities may decline to create a fresh extract requiring processing or analysis. Check applicant eligibility and identity requirements with the responsible office. The rules here concern the mainland.

## Best next steps

1. **Nanjing**. The official workbook contains 1,112 entries on the scattered-tree sheet and 1,100 on the group sheet. Each populated row has a plaque number, count one and an address. Ask for the existing point layer with matching identifiers. A park address cannot locate 1,100 trees.
2. **Beijing**. The old-city listing advertises 9,328 resources and “unconditional open” access. Both CSV and spreadsheet links reached identity authentication. The API requires a personal user key. The schema showed addresses without a coordinate pair. Confirm edition and reuse before obtaining credentials. Keep user keys out of the web client and source repository.
3. **Shanghai**. A 2025 notice adds three ancient trees and two successor trees and removes three dead trees. Reconstructing a census from that notice would misstate both the population and current status. Ask for a dated base register plus subsequent changes. A pruning directive mentioning sample photos is insufficient proof of a street-tree census.
4. **Guangzhou and Shenzhen**. Ask Guangzhou's forestry bureau for the public fields in its heritage management system and Nanshan for the delivery status of its plan. For ordinary street trees, contact the roads or urban greenery custodian separately.
5. **Suzhou and Nanning**. Use Suzhou's 2,307-tree census as a control total if an extract becomes available. Nanning is a restricted research lead. Seek original authority permission for any derivative distribution.

### Suggested wording for a local applicant

Use one department, scope and date per request. Supply required contact and identification details through the agency's official channel. Ask separately for permission if licence terms are absent.

> 申请获取贵单位已制作或保存的【辖区】【年份】年【行道树普查台账／古树名木保护名录】现有电子文件及已有字段说明。希望包括现有的单株编号、树种、调查日期、状态、位置、坐标参考系和数据覆盖范围。如部分字段不宜公开，请提供可区分处理的公开部分。无需另行制作、分析或转换数据。请告知现有公开下载地址或电子文件获取方式，以及适用的数据开放许可、署名要求和再发布条件。

Request an existing electronic inventory and field documentation, including single-tree identifiers, species, survey date, status, position, coordinate system and coverage, where held. Ask for the separable public portion and existing download, attribution and redistribution terms.

### Admission to the atlas

Preserve original script and local IDs. Add search aliases separately and maintain source-specific mappings for taxa, units, planting pits and removal status. Match a held-out sample to authoritative reference points before accepting coordinates. Verify the declared datum, projection, axis order, any provider-specific transformations, location accuracy, restrictions on sensitive trees and applicable mapping and publication requirements with the publisher. Keep uncertain locations unmapped. Verify redistribution and archiving rights before publishing. The Beijing and Guangzhou community samples remain separate from any official series.
