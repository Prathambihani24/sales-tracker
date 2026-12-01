export function parseMetaCsv(input) {
  const records = [];
  let record = [], value = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i+1] === '"') { value += char; i++; }
      else if (quoted || value === '') quoted = !quoted;
      else throw new Error('Unexpected quote in CSV');
    } else if (!quoted && (char === ',' || char === '\n' || char === '\r')) {
      record.push(value.trim()); value = '';
      if (char !== ',') {
        if (char === '\r' && input[i+1] === '\n') i++;
        if (record.some(Boolean)) records.push(record);
        record = [];
      }
    } else value += char;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted field');
  record.push(value.trim());
  if (record.some(Boolean)) records.push(record);
  const headers = (records.shift() || []).map(v => v.toLowerCase().replace(/[^a-z0-9]/g,''));
  const aliases = {
    name:['fullname','name','leadname'], email:['email','emailaddress'], phone:['phone','phonenumber','mobile','mobilenumber'],
    city:['city','location'], role:['role','salonrole','ownermanager','areyouasalonowner'], platform:['platform','source'],
    wantsDemo:['wantsdemo','demorequested','doyouwantademo'],
  };
  const mapping = Object.fromEntries(Object.entries(aliases).map(([key,names]) => [key,headers.findIndex(v=>names.includes(v))]));
  if (!records.length || mapping.name < 0 || (mapping.email < 0 && mapping.phone < 0)) throw new Error('CSV needs a name column and an email or phone column.');
  if (records.length > 200) throw new Error('Split the CSV into batches of 200 leads or fewer.');
  return records.map(row => {
    const fields = Object.fromEntries(Object.entries(mapping).map(([k,i]) => [k,row[i] || '']));
    fields.platform = {ig:'Instagram',instagram:'Instagram',fb:'Facebook',facebook:'Facebook'}[fields.platform.toLowerCase()] || fields.platform;
    fields.wantsDemo = {yes:'Yes',no:'No',true:'Yes',false:'No'}[fields.wantsDemo.toLowerCase()] || 'Unknown';
    return fields;
  });
}
