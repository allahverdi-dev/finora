/** Password-encrypted backup envelopes, Web Crypto only; passwords are never stored. */
const ITERATIONS = 600000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
function unhex(s, max) {
  if(typeof s !== 'string' || s.length % 2 || s.length > max * 2 || !/^[0-9a-f]+$/i.test(s)) throw new Error('Invalid encrypted backup.');
  return Uint8Array.from(s.match(/../g), x=>parseInt(x,16));
}
function api() {
  if (!globalThis.crypto?.subtle) throw new Error('Encrypted backups require a secure browser context.');
  return globalThis.crypto;
}
async function keyFor(password, salt) {
  const subtle = api().subtle;
  const material = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
const associated = encoder.encode('Finora encrypted backup v1');
export async function encryptBackup(text,password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw new Error('Use a password of 12–1024 characters.');
  const plain = encoder.encode(text);
  if (plain.length > 10*1024*1024) throw new Error('Backup exceeds the 10 MB limit.');
  const salt = api().getRandomValues(new Uint8Array(16));
  const iv = api().getRandomValues(new Uint8Array(12));
  const key = await keyFor(password,salt);
  const cipher = await api().subtle.encrypt({name:'AES-GCM',iv,additionalData:associated},key,plain);
  return JSON.stringify({format:'finora-encrypted-backup',version:1,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:hex(salt),iv:hex(iv),data:hex(new Uint8Array(cipher))});
}
export async function decryptBackup(text,password) {
  if(typeof text !== 'string' || text.length > 22*1024*1024 || typeof password !== 'string' || password.length > 1024) throw new Error('Invalid encrypted backup or password.');
  let envelope;
  try{envelope=JSON.parse(text)}catch{throw new Error('Invalid encrypted backup.')}
  if(envelope?.format!=='finora-encrypted-backup'||envelope.version!==1||envelope.kdf!=='PBKDF2-SHA256'||envelope.iterations!==ITERATIONS||envelope.cipher!=='AES-256-GCM')throw new Error('Unsupported encrypted backup format.');
  const salt=unhex(envelope.salt,16),iv=unhex(envelope.iv,12),data=unhex(envelope.data,10*1024*1024+16);
  if(salt.length!==16||iv.length!==12||data.length<16)throw new Error('Invalid encrypted backup.');
  try {
    const key=await keyFor(password,salt);
    const result=await api().subtle.decrypt({name:'AES-GCM',iv,additionalData:associated},key,data);
    return decoder.decode(result);
  }catch{throw new Error('Incorrect password or damaged backup. No data changed.')}
}
