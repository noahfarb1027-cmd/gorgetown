#!/usr/bin/env python3
"""Gorge Town QA test account.

Ensures a dedicated test user exists in the live Supabase project, gives it a fresh random password on every run
(nothing secret is ever stored in the repo), signs in with it and prints the session JSON to stdout, so Playwright
bots can play the real signed-in game.

  python3 scripts/qa/test_account.py [N] > /tmp/session.json

Needs: the Supabase access token injected by the session proxy for api.supabase.com (Management API) and network
access to the project host. The address uses a hyphen, which no real NetID has, so it can never belong to a student;
no email is ever sent to it (the user is created confirmed, and sign-in is by password).
"""
import json, secrets, sys, urllib.request, urllib.error, os

REF = "njnwdjligpigmzkamfgz"
# Optional argument N (2, 3, …) gives extra accounts gorgetown-qaN@cornell.edu, e.g. for two-player tests.
N = int(sys.argv[1]) if len(sys.argv) > 1 else 1
EMAIL = "gorgetown-qa@cornell.edu" if N == 1 else f"gorgetown-qa{N}@cornell.edu"
FIRST, LAST_INITIAL, CLASS_YEAR = ("QA", "B", 2029) if N == 1 else (f"QA{N}", "B", 2029)
API = f"https://api.supabase.com/v1/projects/{REF}"
PROJECT = f"https://{REF}.supabase.co"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def http(url, method="GET", body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {url.split('?')[0]} -> HTTP {e.code}: {e.read().decode()[:400]}")

def sql(q):
    return http(f"{API}/database/query", "POST", {"query": q}, {"Authorization": "Bearer proxy-injected"})

def anon_key():
    for line in open(os.path.join(ROOT, "client/.env.production")):
        if line.startswith("VITE_SUPABASE_ANON_KEY="):
            return line.split("=", 1)[1].strip()
    sys.exit("VITE_SUPABASE_ANON_KEY missing from client/.env.production")

def main():
    pw = secrets.token_urlsafe(24)
    # Create the confirmed user + email identity once; rotate the password every run.
    sql(f"""
do $$
declare v_id uuid;
begin
  select id into v_id from auth.users where email = '{EMAIL}';
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', '{EMAIL}',
      extensions.crypt('{pw}', extensions.gen_salt('bf')), now(),
      '{{"provider":"email","providers":["email"]}}', '{{"qa":true}}', now(), now(), '', '', '', '');
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', '{EMAIL}', 'email_verified', true),
      'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt('{pw}', extensions.gen_salt('bf')), updated_at = now()
      where id = v_id;
  end if;
end $$;""")
    key = anon_key()
    s = http(f"{PROJECT}/auth/v1/token?grant_type=password", "POST", {"email": EMAIL, "password": pw}, {"apikey": key})
    auth = {"apikey": key, "Authorization": f"Bearer {s['access_token']}"}
    # Profile, through the same RPC a real player hits after verifying (idempotent).
    http(f"{PROJECT}/rest/v1/rpc/create_profile", "POST",
         {"p_first": FIRST, "p_last_initial": LAST_INITIAL, "p_class_year": CLASS_YEAR, "p_role": "student"}, auth)
    json.dump(s, sys.stdout)

if __name__ == "__main__":
    main()
