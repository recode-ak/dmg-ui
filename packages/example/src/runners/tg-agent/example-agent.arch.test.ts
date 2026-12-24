import { describe, expect, test } from 'bun:test';
import { ArchReport } from 'dmg-ui/testing/fixtures';
import { ExampleAgentArch } from './example-agent.arch';

describe('граф примера с агентом', () => {
  test('arch:check — нарушений нет, код 0', () => {
    const report = ArchReport.of(ExampleAgentArch);

    expect(report.lines).toEqual([
      'arch:check example-agent: нарушений — 0',
      'arch:check: нарушений нет',
    ]);
    expect(report.code).toBe(0);
  });
});
