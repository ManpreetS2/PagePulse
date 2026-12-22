// domutils 3 is affected by GHSA-42h4-gpjh-8xhf and related advisories, and the
// fixed 4.x line no longer re-exports these guards, which cheerio-select 2 and
// css-select 5 call. Delete this package once cheerio ships without that need.
export * from 'domutils-upstream';
export { hasChildren, isCDATA, isComment, isDocument, isTag, isText } from 'domhandler';
