import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("AURUM_SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("AURUM_SUPABASE_JWT_SECRET", "test-secret-that-is-long-enough-for-hs256-0123456789")
os.environ.setdefault("AURUM_RATE_LIMIT_PER_MINUTE", "1000")
