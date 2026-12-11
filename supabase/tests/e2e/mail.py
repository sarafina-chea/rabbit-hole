# Catches every email and saves it as a file, so tests can read sign-up and reset links.
import asyncio, os, time
from aiosmtpd.controller import Controller
class H:
    async def handle_DATA(self, server, session, env):
        open(f"/tmp/claude-0/s/912043807082/scratchpad/stack/mail/{time.time():.3f}.eml","wb").write(env.content); return '250 OK'
os.makedirs("/tmp/claude-0/s/912043807082/scratchpad/stack/mail", exist_ok=True)
c=Controller(H(), hostname='127.0.0.1', port=2525); c.start()
asyncio.get_event_loop().run_forever()
