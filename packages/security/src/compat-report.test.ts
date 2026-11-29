// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/synthetic-fixtures/index.js';
import { buildCompatibilityReport, type ReportNode } from './index.js';

/** Strings from the fixture that must never appear in a report. */
const SECRETS = [
  'Mario Rossi', 'RSSMRA80A01H501U', 'abc123', 'tok-9f8e7d', 'secret-1', 'never-export-me',
  'DOC-0001', 'DOC-0002', 'DOC-0003', 'Emocromo', 'Referto cardiologico', '25/11/2026', '/documenti/', 'logout',
];

function find(node: ReportNode, pred: (n: ReportNode) => boolean): ReportNode[] {
  return [...(pred(node) ? [node] : []), ...(node.children ?? []).flatMap((c) => find(c, pred))];
}

describe('buildCompatibilityReport', () => {
  let report: ReturnType<typeof buildCompatibilityReport>;

  beforeEach(() => {
    document.documentElement.innerHTML = fixture('fse/document-list.html').replace(/^[\s\S]*?<html[^>]*>/, '');
    report = buildCompatibilityReport(document.documentElement, { host: 'fse.example.it' }, { now: new Date('2026-11-29T00:00:00Z') });
  });

  it.each(SECRETS)('does not leak %s', (secret) => {
    expect(JSON.stringify(report)).not.toContain(secret);
  });

  it('keeps what a developer needs to write selectors', () => {
    const rows = find(report.tree, (n) => n.tag === 'tr' && n.attrs?.class === 'doc-row');
    expect(rows).toHaveLength(4);
    expect(rows[0]!.attrs!['data-doc-id']).toBe('[present]');
    const links = find(report.tree, (n) => n.tag === 'a');
    expect(links[0]).toMatchObject({ attrs: { class: 'btn-download', href: '/[seg]/[seg].pdf' }, text: 'Scarica PDF' });
    expect(links[2]!.attrs!.href).toBe('javascript:[masked]');
  });

  it('replaces data text with length placeholders', () => {
    const title = find(report.tree, (n) => n.attrs?.class === 'doc-title')[0]!;
    expect(title.text).toBe('[text 17]');
  });

  it('drops forms, inputs and scripts entirely', () => {
    expect(find(report.tree, (n) => ['form', 'input', 'script', 'head'].includes(n.tag))).toEqual([]);
  });

  it('masks class tokens that embed data', () => {
    document.body.innerHTML = '<div class="row user-RSSMRA80A01H501U id-123456 ok"></div>';
    const r = buildCompatibilityReport(document.body, { host: 'x' });
    expect(r.tree.children![0]!.attrs!.class).toBe('row [masked] [masked] ok');
  });

  it('keeps ordinary utility classes', () => {
    document.body.innerHTML = '<div class="col-md-6 mt-2 h1 btn-primary DataTable"></div>';
    const r = buildCompatibilityReport(document.body, { host: 'x' });
    expect(r.tree.children![0]!.attrs!.class).toBe('col-md-6 mt-2 h1 btn-primary DataTable');
  });

  it('marks external links without revealing them', () => {
    document.body.innerHTML = '<a href="https://tracker.example.com/u/42?email=a@b.it">x</a>';
    const r = buildCompatibilityReport(document.body, { host: 'x' });
    expect(r.tree.children![0]!.attrs!.href).toBe('https://[external]/[seg]/[seg]');
  });

  it('records only the host', () => {
    expect(Object.keys(report)).toEqual(['format', 'generatedAt', 'host', 'tree', 'stats']);
    expect(report.host).toBe('fse.example.it');
  });
});
