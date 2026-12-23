export class Reports {
    static with(reports, report, identity) {
        return [...reports.filter((entry) => identity(entry) !== identity(report)), report];
    }
}
//# sourceMappingURL=reports.js.map