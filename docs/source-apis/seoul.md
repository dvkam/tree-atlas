# Seoul street-tree sites · 서울특별시

[서울시 가로수 위치 정보](https://data.seoul.go.kr/dataList/OA-23040/S/1/datasetView.do) is published by 서울특별시 정원도시국 조경과. Tree Atlas uses the single listed file `2026 서울시 가로수 위치정보.xlsx`, downloaded 27 December 2026. Reproduce the file download with an HTTP POST to [the city's file endpoint](https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false) using `infId=OA-23040&seqNo=&seq=1&infSeq=4`. No API key is needed.

## Coverage and fields

There are **287,636 data rows** after three headings per worksheet. Twenty-five district offices, 중부공원여가센터 and 서울시설공단 account for the 27 sheets. The catalogue lists **284,071** under text/CSV, 3,565 fewer. The file is the unit of acquisition. The discrepancy remains unresolved. Do not mix in the older WGS1984 feed or separate district files.

- The source lacks individual tags. ID `01-00004` means the first sheet and Excel row 4, valid only within the release.
- Search the managing unit (자치구), road (노선) and original Hangul plant description (수종). There are 280,387 named entries with 70 distinct labels. Some describe groups such as cherry trees (벚나무류). The atlas omits road-number and parcel addresses.
- The species column includes 5,881 vacant planting sites (공분), one manual shade structure ((수동)폭염그늘막) and 1,367 other entries (기타). They remain inventory records with notes and no species suggestion. Measurements, planting dates, individual observation dates and current condition are unknown.
- The source gives separate 경도 and 위도 in decimal degrees, with no stated datum. The 287,635 complete pairs are distinct. Row `14-00268` lacks latitude and stays searchable without a point.

## Geographic and rights checks

A check against the [1 October 2026 SGIS-based administrative areas](https://github.com/vuski/admdongkor/blob/3bc00489b76696db864bdbea4b19985cdfa8b403/ver20261001/HangJeongDong_ver20261001.geojson) flagged 828 points outside or on the union of 427 Seoul polygons. All fell within a 0.005° outward buffer. The release preserves the city’s locations with notes. These data describe the managing authorities' holdings. They do not define the city limit.

The November 23 metadata revision states `이용허락범위 제한 없음` in both displays and `제3저작권자 없음`. These current terms resolve the older research note about Type 4 for this acquisition. The workbook contains no separate licensing notice. [Seoul Open Data Plaza terms](https://data.seoul.go.kr/etc/accessTerms.do) articles 10 and 11 allow reuse with attribution. Retain the wording **서울특별시 공공데이터** on the results page. The statistical boundary check credits Statistics Korea SGIS under [KOGL Type 1](https://www.kogl.or.kr/info/licenseType1.do), modified by [vuski/admdongkor](https://github.com/vuski/admdongkor/blob/master/LICENSE-DATA) under CC BY 4.0. No boundary layer is supplied.

See [NOTICE](../../NOTICE), the [workbook adapter](../../scripts/asia/seoul.py) and the [screening and refresh procedure](../expansion/asia.md).
