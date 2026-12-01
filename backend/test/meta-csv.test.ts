import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMetaCsv} from '../../src/meta-csv.js';

test('Meta CSV reads quoted names and ignores technical columns', () => {
  const rows = parseMetaCsv('ad_id,full_name,email,phone_number,platform,wants_demo\r\n42,"Glow, ""Studio""",glow@example.com,+919123456789,ig,yes\r\n');
  assert.deepEqual(rows,[{name:'Glow, "Studio"',email:'glow@example.com',phone:'+919123456789',platform:'Instagram',wantsDemo:'Yes',role:'',city:''}]);
  assert.throws(()=>parseMetaCsv('full_name,email\n"broken'),/unclosed/);
  assert.throws(()=>parseMetaCsv('ad_id,ad_name\n1,Example'),/name column/);
});
