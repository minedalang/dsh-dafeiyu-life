"""NET-02 two-hour social policy shared across Node and Python ledger writers."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'))
import shared_read_budget as budget

M=60_000
H=60*M
START=1_800_000_000_000
REPLIES='mcp:bili_received_replies'
MENTIONS='mcp:bili_received_at_and_likes'

class Net02SocialPolicy(unittest.TestCase):
    def test_global_cooldown_then_five_minute_per_endpoint_floor(self):
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/'bili-read-budget.json'
            now=START
            with patch.object(budget.time,'time',side_effect=lambda:now/1000):
                budget._note_limit(file,REPLIES)
                state=budget._ledger(file)
                self.assertEqual(state['blockedUntil'],START+5*M)
                self.assertEqual(state['socialProtectionUntil'],0)
                self.assertEqual(state['socialSafeUntil'],START+2*H)
                now+=4*M
                with self.assertRaises(budget.ReadBudgetDeferred) as caught:
                    budget._acquire(file,MENTIONS)
                self.assertEqual(caught.exception.reason,'platform-cooldown')
                now+=M
                budget._acquire(file,REPLIES)
                budget._acquire(file,MENTIONS)
                now+=4*M
                with self.assertRaises(budget.ReadBudgetDeferred) as caught:
                    budget._acquire(file,REPLIES)
                self.assertEqual(caught.exception.reason,'social-rate-protection')
                self.assertEqual(len(budget._ledger(file)['attempts']),2)
                now+=M
                budget._acquire(file,REPLIES)
                now=START+2*H-1
                budget._acquire(file,REPLIES)
                now+=1
                budget._acquire(file,REPLIES)
                budget._note_limit(file,MENTIONS)
                state=budget._ledger(file)
                self.assertEqual(state['socialSafeUntil'],now+2*H)
                self.assertEqual(state['blockedUntil'],now+10*M)

    def test_legacy_deadline_normalized_once_and_global_cooldown_retained(self):
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/'bili-read-budget.json'
            file.write_text(json.dumps(dict(version=1,attempts=[],blockedUntil=START+5*M,
                backoffCount=1,socialProtectionUntil=START+15*M,socialSafeUntil=START+6*H,
                rateLimitEvents=[{'at':START,'kind':'dm-list'}])),encoding='utf8')
            with patch.object(budget.time,'time',return_value=(START+5*M)/1000):
                self.assertEqual(budget._ledger(file)['socialSafeUntil'],START+2*H)
                self.assertEqual(budget._ledger(file)['blockedUntil'],START+5*M)
                budget._acquire(file,REPLIES)
                state=budget._ledger(file)
                self.assertEqual(state['socialObservationMs'],2*H)
                self.assertEqual(state['socialSafeUntil'],START+2*H)
                self.assertEqual(state['rateLimitEvents'],[{'at':START,'kind':'dm-list'}])

if __name__=='__main__':
    unittest.main()
