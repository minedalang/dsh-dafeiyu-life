import assert from 'node:assert/strict'
import {createHash,createHmac} from 'node:crypto'

// Only exempt exact, independently verified opaque fields from the substring
// check. A coincidental UID inside a legitimate digest is not a plaintext leak.
// Any extra field, wrong digest, raw source key, UID or message still fails.
export function assertPublicPersonalityPrivacy(raw,{salt,proof,forbidden=[]}){
 const data=JSON.parse(raw)
 assert.match(salt,/^[a-f0-9]{64}$/)
 assert.equal(data.participantSalt,salt,'participant salt must be unchanged')
 const evidence=data.traits.social_openness.evidence
 assert.deepEqual(evidence.map(({id,actor})=>({id,actor})),proof.map(e=>({
  id:createHash('sha256').update(String(e.id)).digest('hex').slice(0,24),
  actor:createHmac('sha256',Buffer.from(salt,'hex')).update(String(e.actorUid)).digest('hex').slice(0,24),
 })), 'persisted identifiers must match the actual evidence and salted UID digests')
 // Remove only the exact fields verified above; leave all other keys and
 // values in the scan, including any unexpected nested field.
 delete data.participantSalt
 for(const e of evidence){delete e.id;delete e.actor}
 const remaining=JSON.stringify(data)
 for(const e of proof){
  assert.ok(!remaining.includes(String(e.actorUid)),'plaintext UID outside verified digest fields')
  assert.ok(!remaining.includes(e.key),'plaintext source key outside verified digest fields')
 }
 for(const value of forbidden)assert.ok(!raw.includes(value),'plaintext content in personality ledger')
}
