// Validate exactly the same UTF-8 document and schema as the Host, offline.
import {readFileSync} from 'node:fs'
import {decodeAnnouncementDocument} from '../lib/emergency-announcements.mjs'
const path=process.argv[2]
if(!path){console.error('Usage: node scripts/validate-announcements.mjs <emergency.json>');process.exitCode=1}
else try{
 const rows=decodeAnnouncementDocument(readFileSync(path))
 console.log(`OK: ${rows.length} notice(s), schema 1`)
}catch(error){console.error(`Invalid announcements: ${error.message}`);process.exitCode=1}
