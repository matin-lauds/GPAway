'use strict';

// Shared by the catalog, calendar, guide and public course examples.
// [] is a verified empty list. null means the lookup needs another attempt.
// The returned strings are plain text. Callers must escape them in HTML.
window.GPAwayPrerequisiteLines = function prerequisiteLines(row, local) {
  if (!Array.isArray(row?.items) || row.status !== (row.items.length ? 'listed' : 'none')) return null;
  const lines = [];
  for (const item of row.items) {
    if (!item || !['prerequisite', 'corequisite', 'either', 'other'].includes(item.kind) ||
        typeof item.text !== 'string' || !item.text.trim() ||
        (item.note != null && typeof item.note !== 'string')) return null;
    if (item.kind === 'corequisite') continue;
    const qualifiers = [];
    if (item.kind === 'either') qualifiers.push(local('可同修', 'May be taken concurrently'));
    if (item.required === false) qualifiers.push(local('非必需', 'Optional'));
    if (item.invalid || item.kind === 'other') qualifiers.push(local('需核实', 'Check with the university'));

    // Omit stock timing explanations, retaining grades, placement and exceptions.
    const note = (item.note || '').trim().replace(
      /^Must be (?:completed prior to taking|(?:taken either|completed) prior to or at the same time as) this course(?:\.\s*|$)/i, '');
    lines.push([item.text.trim(), note, ...qualifiers].filter(Boolean).join(' · '));
  }
  return !lines.length && row.stale ? null : lines;
};
