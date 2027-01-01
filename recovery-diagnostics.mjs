// Pure helpers: operate only on synthetic snapshot metadata, never log values.
// Input schema is the frozen logical snapshot catalog and per-table digest map.
const safeKey = k => /^[a-zA-Z0-9_.-]{1,96}$/.test(k) ? k : '[redacted-key]';
export function firstDifference(expected, actual, path = '$') {
  if (Object.is(expected, actual)) return null;
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual)) return path + ': type';
    if (expected.length !== actual.length) return path + ': array_length';
    for (let i = 0; i < expected.length; i++) {
      const found = firstDifference(expected[i], actual[i], path + '[' + i + ']');
      if (found) return found;
    }
    return null;
  }
  if (expected !== null && actual !== null && typeof expected === 'object' && typeof actual === 'object') {
    const keys = Object.keys(expected).sort(), others = Object.keys(actual).sort();
    if (keys.length !== others.length || keys.some((key, i) => key !== others[i])) return path + ': key_set';
    for (const key of keys) {
      const found = firstDifference(expected[key], actual[key], path + '.' + safeKey(key));
      if (found) return found;
    }
    return null;
  }
  return path + ': value';
}
export function strictCompare(expected, actual, label, report = console.log) {
  if (!/^[A-Z0-9_]{1,80}$/.test(label)) throw new Error('invalid_check_label');
  const diff = firstDifference(expected, actual);
  if (diff) {
    report('FAIL_CHECK ' + label + ' ' + diff);
    throw new Error('logical_snapshot_mismatch');
  }
  report('PASS_CHECK ' + label);
}
export function checked(ok, label, report = console.log) {
  if (!/^[A-Z0-9_]{1,80}$/.test(label)) throw new Error('invalid_check_label');
  if (!ok) {
    report('FAIL_CHECK ' + label);
    throw new Error('named_assertion_failed');
  }
  report('PASS_CHECK ' + label);
}
