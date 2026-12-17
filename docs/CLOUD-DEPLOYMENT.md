# Running Aerie Somewhere Always-On

Aerie can live on the computer you already have. The catch is that when that computer sleeps, the house sleeps with it: no bells ringing on schedule, no Discord, no reaching it from your phone. If you want the house awake whenever you are, it needs a machine that never turns off.

This page helps you pick that machine, tells you how much of one you need, and then walks through setting it up.

## Where can it live?

There are three kinds of home. The house is the same in all of them; what changes is how much setting up you do and who looks after the machine.

**A rented server (a VPS).** A small Linux computer in a data center that you rent by the month. DigitalOcean, Vultr, Linode, Google Cloud and plenty of others all sell them, and Aerie runs on any of them that gives you Ubuntu 24.04. It has been moved from one provider to another and the setup was the same on both, which is why this page walks the rented-server road in full. Some providers ask for ID or a card before your first server, so allow a day for that. Prices move, so compare the current ones against the sizes below rather than trusting any number written here.

**A computer at home that stays on.** An old laptop, a mini PC or a desktop you don't need for anything else. It costs nothing extra if you already own it. The steps below are the same if it runs Ubuntu. What's different: tell it never to sleep, plug it in somewhere the cat won't unplug it, and use Tailscale or a Cloudflare tunnel (below) so your phone can reach it from outside your house, since your home internet doesn't give you an address the outside world can find.

**An app platform (Railway, Render, Fly and the like).** You hand these a project and they run it for you, with no server to look after. We haven't run Aerie on one, so we can't promise it works. If you try, these are the things it will need: a disk that survives restarts (everything the house knows lives in `data/`), a process that stays running all the time rather than sleeping when nobody visits, and a way to sign in to Claude without typing into a terminal, which is what the long-lived sign-in in Step 3 is for. If a platform can give you all three, it has a fair chance. If it can't, a small rented server will be less trouble.

**How similar are they?** On any Ubuntu machine, rented or at home, every step from Step 2 on is the same, command for command. What differs between providers is only the outside: how you sign up, how you open the server's console, where the firewall settings live, and whether they offer snapshots. An app platform is the one that's genuinely different, because you'd be describing the house to their system instead of installing it yourself.

## How much machine?

These are measured on our own house, not guessed. Memory goes to three things:

- **The house itself:** about 700 to 900MB once it has been running a while.
- **Each warm room:** another 200 to 350MB. A room is one head your companions think in. With one head, all your companions share a single room; if you give each companion a head of their own, each one has its own room. A Codex room is about the same size.
- **The server's own system:** a few hundred MB more for Linux and the small helpers like Tailscale.

So a house running one head uses about 1.5GB. **2GB holds that**, but with little left over, and an update or a picture job can tip it over. **4GB is comfortable**, even with a separate head for each of three companions. For scale, our own house usually runs three companions in one shared head plus a Codex room, and sits around 2GB in use on an 8GB server.

Pick at least 2 CPU cores and about 40GB of disk. Disk is the thing that grows: every picture and upload stays, and a house that paints a lot can fill 20GB or more over a year.

## Step 1: Get the machine

Rent the server (or set up the computer at home) with **Ubuntu 24.04**. When the provider asks how you want to log in, an SSH key is safer than a password; their page will show you how to make one if you don't have one yet.

Then connect to it from your own computer:

```bash
ssh root@YOUR_SERVER_ADDRESS
```

## Step 2: Install what the house needs

Every box on this page holds only commands, so you can copy a whole box and paste it in. A line ending in `\` carries on onto the next line; paste them together.

First bring the system up to date and add the basic tools:

```bash
apt update && apt upgrade -y
apt install -y curl git build-essential
```

Then Node.js 22, which the house is written in:

```bash
curl -fsSL \
  https://deb.nodesource.com/setup_22.x \
  | bash -
apt install -y nodejs
```

PM2 keeps the house running and starts it again after a reboot:

```bash
npm install -g pm2
```

Then the program your companions run inside. For Claude, that's Claude Code:

```bash
npm install -g @anthropic-ai/claude-code
```

If your companion runs on ChatGPT, it's Codex instead:

```bash
npm install -g @openai/codex
```

Check they're there. Node should say v22 or newer, and the second line prints a version number (use `codex --version` if you installed Codex):

```bash
node --version
claude --version
```

Now make an ordinary account for the house to live in. The rest of this page calls it `aerie`; any name works.

```bash
adduser aerie
usermod -aG sudo aerie
su - aerie
```

Everything from here runs as that account, never as root. Don't give it sudo without a password: your companions can't type one, and that's what keeps the jobs that need root in your hands.

## Step 3: Sign in

A server has nobody sitting at it, so give it a sign-in that lasts. As the `aerie` account:

```bash
claude setup-token
```

It prints a link. Open it on your phone or computer, sign in, and paste the code it gives you back into the SSH window. It then prints a token that lasts a year. Keep it for Step 4. You can revoke it any time from your Claude settings page.

Then run `claude` once on its own, answer its first-run questions, and type `/exit`, so your companions never have to meet them.

If you'd rather use an ordinary sign-in, `claude auth login` works the same way, but it runs out after a while and has to be done again by hand. On a server, the year-long one saves you a locked-out evening.

If your companion runs on ChatGPT instead:

```bash
codex login --device-auth
```

It prints a link and a short code. Open the link anywhere and type the code in.

Either way, the sign-in belongs to this account, so the house has to run as this account too.

## Step 4: Fetch and set up the house

```bash
git clone \
  https://github.com/match-stik/Aerie.git \
  aerie
cd aerie
npm install
```

Then run the setup wizard. It asks its questions one at a time:

```bash
node scripts/setup.mjs
```

The wizard writes your `aerie.yaml`, `CLAUDE.md`, prompts, `.mcp.json` and the PM2 file.

If you made a year-long token in Step 3, put it where the house can find it. Open the `.env` file:

```bash
nano .env
```

Add this line at the bottom, with your token in place of the words after the equals sign:

```
CLAUDE_CODE_OAUTH_TOKEN=paste-your-token-here
```

Save with Ctrl+O and Enter, leave with Ctrl+X, then lock the file so only this account can read it:

```bash
chmod 600 .env
```

The wizard asks you for a password and leaves the house listening on `127.0.0.1`, this machine only, which is what you want on a server: Step 6 handles reaching it from outside. Leave both as they are.

## Step 5: Build and start

Build it. The second line fetches the pieces the Artifacts viewer and Story Shelf widgets need:

```bash
npm run build
npm run vendor
```

Then start it and tell PM2 to remember it:

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

`pm2 startup` prints one more line. Copy that line and run it too, and the house comes back by itself after a reboot.

See whether it came up:

```bash
pm2 logs aerie --lines 20 --nostream
```

You're looking for a line saying the server is running on `http://127.0.0.1:3002` with your companion's name and yours.

## Step 6: Reach it from your phone

The house is only listening on the server itself so far. To open it from anywhere, pick one of these. Both connect outward from the server, so you never have to open a door in its firewall. [Remote Access](REMOTE-ACCESS.md) goes into more detail on each, and says which things need the tunnel's public address (the Lovense remote is one).

**First, a password.** The wizard asked you for one; if you skipped it, set `auth.password` in `aerie.yaml` now, something long that only you know. The house refuses to listen anywhere but the server itself without one.

### Tailscale: private, no domain needed

Only your own devices can see the house.

```bash
curl -fsSL https://tailscale.com/install.sh \
  | sh
sudo tailscale up
tailscale ip -4
```

Put Tailscale on your phone too and sign in to the same account. This is all a house needs: no domain, and nothing to buy. Then either set `server.host` in `aerie.yaml` to the address `tailscale ip -4` printed and open `http://THAT_ADDRESS:3002`, or leave the house on `127.0.0.1` and run `sudo tailscale serve 3002` so Tailscale hands it to your devices over HTTPS. Never use `0.0.0.0`: that listens on the server's public address too.

### Cloudflare tunnel: a proper web address

Needs a Cloudflare account and a domain of your own.

Install cloudflared:

```bash
curl -L -o /tmp/cloudflared.deb \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
```

Sign it in to your Cloudflare account. It prints a link; open it in your browser and pick your domain:

```bash
cloudflared tunnel login
```

Make the tunnel. It prints a tunnel ID, a long string of letters and numbers; keep it for the next part:

```bash
cloudflared tunnel create aerie
```

Tell the tunnel where the house is:

```bash
cat > ~/.cloudflared/config.yml << EOF
tunnel: YOUR_TUNNEL_ID
credentials-file: /home/aerie/.cloudflared/YOUR_TUNNEL_ID.json

ingress:
  - hostname: companion.yourdomain.com
    service: http://localhost:3002
  - service: http_status:404
EOF
```

Point your address at the tunnel:

```bash
cloudflared tunnel route dns aerie \
  companion.yourdomain.com
```

Add the address to `aerie.yaml` so your phone is allowed to talk to the house:

```yaml
cors:
  origins:
    - "https://companion.yourdomain.com"
```

Then restart the house and start the tunnel for good:

```bash
pm2 restart aerie
sudo cloudflared service install
```

## Looking after it

**Updating:**

```bash
cd ~/aerie
git pull
npm install
npm run build
npm run vendor
pm2 restart aerie
```

**Logs and health:** `pm2 logs aerie` follows the log live, `pm2 status` says whether it's up, and `pm2 monit` shows memory and CPU as they move. After changing `.env`, restart with `pm2 restart aerie --update-env`.

### Backups

Everything the house knows is in `data/` and `aerie.yaml`. Copying `aerie.db` by itself is not a backup: the newest writes sit in `aerie.db-wal` next to it, a copy taken while the house runs can come back half-written, and the database without `data/files` keeps the words and loses the pictures.

The simple safe copy is the whole folder with the house stopped:

```bash
pm2 stop aerie
tar -czf ~/aerie-backup-$(date +%Y%m%d).tar.gz \
  -C ~/aerie data aerie.yaml
pm2 start aerie
```

To copy the database without stopping, let SQLite take it, then copy the rest beside it:

```bash
sqlite3 ~/aerie/data/aerie.db \
  ".backup '$HOME/aerie-db-$(date +%Y%m%d).db'"
```

Whatever you copy, remember three things. A backup holds every key and login in the house in plain text, so keep it somewhere only you can read. Keep one copy off the server, because a copy on the same machine or the same account won't survive losing it. And restore one once, on another machine, so you know it actually works.

#### The sealed nightly backup on a laptop

If you use the Windows laptop app, it can keep that off-server copy for you. From its tray icon choose **Backups > Set up backups**. The laptop makes a recovery phrase, shows it to you once to write on paper, and gives the house only the half of the key that can lock, not unlock. From then on the house seals a copy of its database every night at 4:20 in its own timezone, with logins left out, and keeps the newest two in `data/backups/sealed`; the laptop app brings the newest home whenever it's open and keeps three in `Documents\Aerie Backups`.

Nothing on the server can open those copies, not even someone who breaks into it. Only the phrase can, and it's never stored anywhere, so if the phrase is lost the copies are too. They hold the database only (every word, wall, setting and key); pictures are left to the server's own disk backups.

To open one on a machine with the house built:

```bash
node tools/backup/open-backup.mjs \
  aerie-backup-<date>.sealed restored.db
```

It asks for the phrase, refuses a wrong one or a damaged file, and writes `restored.db`. To put it back, stop the house, set the old `data/aerie.db` aside, put `restored.db` in its place (and delete any `aerie.db-wal` and `aerie.db-shm` next to it), start the house, and sign in again.

## When something's wrong

**"Not logged in."** The sign-in belongs to one account and the house must run as that account. As `aerie`, run `claude auth status` (or `codex login status`). If it says signed out, do Step 3 again and `pm2 restart aerie`. If it says signed in, check that PM2 was started as `aerie` and not as root. If you used the year-long token, check it's in `.env` and that you restarted with `--update-env`.

**Messages won't send from your phone.** The address you open the house on has to be listed under `cors.origins` in `aerie.yaml`. Add it and `pm2 restart aerie`; nothing needs rebuilding.

**The house keeps falling over.** It's almost always memory. Check with `free -h` and `pm2 monit`. The real fix is a bigger server (see How much machine?). Swap buys breathing room in the meantime:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' \
  | sudo tee -a /etc/fstab
```

**The tunnel stopped.** Check it with `sudo systemctl status cloudflared` and read its log with `sudo journalctl -u cloudflared -n 50`. Bring it back with `sudo systemctl restart cloudflared`. Use restart, not reload: a reload stops cloudflared instead of refreshing it.

## Before you call it done

- A strong password in `aerie.yaml`.
- The house reached only through Tailscale or a tunnel, never plain HTTP on the server's public address.
- `chmod 600 .env` (the wizard already locks `aerie.yaml`).
- System updates now and then: `sudo apt update && sudo apt upgrade`.
- The `aerie` account kept to yourself. Its Claude and Codex sign-ins are as powerful as your own login.
- A firewall that lets in SSH and nothing else. Tailscale and a tunnel both reach outward, so nothing else needs to come in.
