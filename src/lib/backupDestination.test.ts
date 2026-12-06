import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatSanitizedSubpath, sanitizeSubpathSegments } from './backupDestination.ts';

describe('backupDestination subpath sanitization', () => {
  it('strips traversal segments, drive prefixes, and invalid filename characters', () => {
    assert.deepEqual(sanitizeSubpathSegments('../etc/passwd'), ['etc', 'passwd']);
    assert.deepEqual(sanitizeSubpathSegments('C:\\Users\\ENEM\\..\\Simulados\\2026'), ['Users', 'ENEM', 'Simulados', '2026']);
    assert.equal(formatSanitizedSubpath(' /Meus:Backups*/ENEM 2026/ '), 'MeusBackups/ENEM 2026');
    assert.equal(formatSanitizedSubpath('../../../'), '');
  });
});
