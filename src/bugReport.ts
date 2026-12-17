export function bugReportUrl(title: string, steps: string, version: string, device: string, evidence: string) {
  const fields = {
    template: 'bug_report.yml',
    title: '[Music Bank] ' + title.trim(),
    version,
    device,
    steps: steps.trim(),
    evidence,
  };
  const query = Object.entries(fields)
    .map(([key, value]) => key + '=' + encodeURIComponent(value))
    .join('&');
  return 'https://github.com/GioMocchi03/music-bank/issues/new?' + query;
}
