// 운영 nginx는 확장자 없는 /privacy 등을 Flutter 앱 셸로 돌려주므로,
// 실제 문서를 반환하는 .html 경로를 쓴다. Express도 같은 문서를 확장자 없이 서빙하지만
// 앱·스토어 등록에는 이 .html 주소가 기준이다.
const kPrivacyUrl = 'https://secretbase.cloud/privacy.html';
const kTermsUrl = 'https://secretbase.cloud/terms.html';
const kDeleteAccountUrl = 'https://secretbase.cloud/account-deletion.html';
