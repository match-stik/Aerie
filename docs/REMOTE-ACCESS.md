# Reaching Your House From Elsewhere

Out of the box the house only answers the computer it runs on. That's the safe start, and it means your phone can't see it yet. This page covers the three ways to change that, from the smallest step to the biggest. Most people want the second one.

Whichever you pick, set a password first. The house won't agree to listen anywhere but its own machine without one: it stops at start-up and tells you so. Open `aerie.yaml` and put something long that only you know here:

```yaml
auth:
  password: "something long and yours"
```

## 1. Your home wifi only

The phone and the computer are on the same wifi, and you only want to talk to the house from inside your home.

In `aerie.yaml`, set the house to listen on your home network:

```yaml
server:
  host: "0.0.0.0"
```

Restart the house, then find the computer's address on your network:

- **Windows:** run `ipconfig` and look for the IPv4 Address, usually starting `192.168.`
- **macOS:** System Settings, then Network, then your connection
- **Linux:** run `hostname -I`

On your phone, open that address with `:3002` on the end, for example `http://192.168.1.20:3002`.

The catch: it stops working the moment you leave the house, and `0.0.0.0` means every network that computer joins can reach it. On a laptop that goes to cafes, that's not what you want. Use the next one instead.

## 2. Tailscale: anywhere, just your own devices

Tailscale makes a small private network out of your own devices. Your phone can reach the house from work, from the car on mobile data, from anywhere, and nobody else can. There's no router setting, no domain to buy, and it's free for personal use.

Install Tailscale on the computer the house runs on (tailscale.com/download) and sign in. Then install it on your phone from the App Store or Play Store and sign in to the same account.

Now pick how the house should show up on that network. Either way works.

**The simple way: hand it to Tailscale.** Leave `host` at `127.0.0.1` in `aerie.yaml` and run this on the house's computer:

```bash
tailscale serve --bg 3002
```

It prints an address like `https://your-computer.your-tailnet.ts.net`. Open that on your phone. Tailscale handles the HTTPS certificate for you, and the house still only listens to its own machine.

**Or: let the house listen on its Tailscale address.** Find the address:

```bash
tailscale ip -4
```

It prints something starting `100.`. Put that in `aerie.yaml`:

```yaml
server:
  host: "100.x.y.z"
```

Restart the house and open `http://100.x.y.z:3002` on your phone. Use the Tailscale address itself, not `0.0.0.0`; `0.0.0.0` would answer every network the computer is on, not just yours.

## 3. A Cloudflare tunnel: a proper web address

This gives the house a real address like `https://companion.yourdomain.com` that works in any browser, and the Android app can use it. You need a domain of your own (Cloudflare sells them for around ten dollars a year) and a free Cloudflare account with that domain added. Your password matters most here, because the address is public.

Install cloudflared on the house's computer. On Windows:

```bash
winget install Cloudflare.cloudflared
```

On macOS:

```bash
brew install cloudflared
```

On Ubuntu or Debian Linux:

```bash
curl -L -o cloudflared.deb \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared.deb
```

(The `\` at the end of a line means it carries on to the next one; paste them together.)

Sign it in. It opens your browser, and you pick your domain:

```bash
cloudflared tunnel login
```

Make the tunnel. It prints a tunnel ID, a long string of letters and numbers; keep it for the next part:

```bash
cloudflared tunnel create aerie
```

Tell the tunnel where the house is. Make a file called `config.yml` in the `.cloudflared` folder in your home folder, with your tunnel ID and your own address in it:

```yaml
tunnel: YOUR-TUNNEL-ID
credentials-file: /home/you/.cloudflared/YOUR-TUNNEL-ID.json

ingress:
  - hostname: companion.yourdomain.com
    service: http://localhost:3002
  - service: http_status:404
```

Point your address at the tunnel:

```bash
cloudflared tunnel route dns aerie \
  companion.yourdomain.com
```

Add the address to `aerie.yaml`, so the house knows to trust it:

```yaml
cors:
  origins:
    - "https://companion.yourdomain.com"
```

Restart the house, then start the tunnel for good, so it comes back by itself after a reboot. On Windows leave off the `sudo`:

```bash
sudo cloudflared service install
```

Your companion is now at `https://companion.yourdomain.com`.

## Which one do you need?

Tailscale alone is enough for most houses. It needs no domain, so there is nothing to buy or renew. A few things do need an address the open internet can see, and only a tunnel (or something like it) gives you that:

- **The Lovense remote.** The Lovense app reports back to the house through the Callback URL in your Lovense developer dashboard ([LOVENSE.md](LOVENSE.md)), and Lovense's servers can't reach inside your Tailscale.
- **Any outside service that has to call the house**, rather than the house calling it. A privacy page some developer sign-ups ask for is the same: it has to be a public page, though it can live anywhere, GitHub Pages included.
- **Devices that aren't on your Tailscale**, like a friend's phone or a work computer you can't install it on.

Everything else works the same on either road.

**If Tailscale drops on your phone,** the app can't reach the house until it's back on. On Android you can stop that happening: in your phone's VPN settings, set Tailscale as the always-on VPN and it reconnects by itself.

**Your bells don't need either road.** They run on the house's own computer and ring whether your phone is connected or not, and the notification reaches your phone through Google's or the browser's push service, not through Tailscale or the tunnel. You only need a road to open the app and read what they said.

**The Android app** is built around one address ([ANDROID-APP.md](ANDROID-APP.md)). Build it with your tunnel address, or with your Tailscale `.ts.net` address if that's the only road you have. Switching later means building it again with the new address.

## On your phone's home screen

Once the house has an HTTPS address (Tailscale's serve address or a tunnel), you can put it on your phone's home screen like an app. In Safari on an iPhone, tap Share, then Add to Home Screen. In Chrome on Android, open the menu and tap Install app.

It opens full screen like an app, and it can show you notifications when the house reaches out: switch on Push Notifications in Settings once it's on your home screen. It doesn't work offline; it's a window onto the house, so it needs the house to be reachable. The Android app in [ANDROID-APP.md](ANDROID-APP.md) does more, if you want it.

## Before you call it done

- A password is set in `aerie.yaml`, a long one.
- Anything reaching the house from outside your home goes through Tailscale or a tunnel, never a port opened on your router.
- Node.js gets updated now and then.
- You glance at the log once in a while (`pm2 logs aerie` if you run it with PM2).

One protection is on without you doing anything: the house refuses any request that would change something unless it came from the house's own page. If one of your own devices is ever refused by it, the house's log says why. You can have it write a warning instead of refusing while you find out, by setting `security.csrf_mode` to `report` in the database (there's no screen for it, on purpose):

```bash
sqlite3 data/aerie.db \
  "INSERT OR REPLACE INTO config (key, value) VALUES ('security.csrf_mode', 'report')"
```

Set it back to `enforce` once you know what it was.
