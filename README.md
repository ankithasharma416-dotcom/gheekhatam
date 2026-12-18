# Gheekhatam

Night street racing in the browser, for up to 8 players.

## Start the game

Needs [Node.js](https://nodejs.org) 18 or newer.

```powershell
npm install
npm start
```

Then open <http://localhost:3000>.

## Play with friends far away (internet)

Double-click **play-online.cmd** (or run `npm run online`). It uses Pinggy, a free tunnel that needs no sign-up
and no install: Windows' built-in ssh is enough.

1. Open the `https://….run.pinggy-free.link` link it prints.
2. Click **Host a game**, then **Copy invite link** and send it to your friends.
3. They open it, pick a car and click **Join**. Start the race when everyone is in.

The first time anyone opens the link, Pinggy shows a "Caution" page: click **Enter site** to reach the game.
`askpass.cmd` answers Pinggy's blank password for you, so keep it in the folder.

Your computer is the server, so keep the window open and your laptop awake. Free links last 60 minutes; the window
then makes a new link by itself, and friends need that new one. In a test, other cars showed up about a
quarter of a second late. Your own car never waits for the network.

The link's address contains your home internet's public IP address, so share it only with friends.

(Cloudflare's free quick links never became reachable in testing, and localhost.run delayed cars by 3–7 seconds,
so neither is used.)

For a link that never changes and works with your laptop off, push this folder to GitHub and deploy it on
[Render](https://render.com) as a Blueprint (`render.yaml` is ready). Free servers sleep when idle, so the
first visit can take a minute.

## Play on the same Wi-Fi

Run `npm start`. Friends open the `http://192.168.…:3000` address printed in the terminal and enter your code.
If Windows asks about the firewall, allow Node.js on private networks.

## Cars and map

Pick from Ferrari 488, BMW M4, Lamborghini Huracán, Porsche 911 and Mahindra Thar, each in eight colours.
The cars are simple models made for this game, not official ones, so rename them before sharing the game widely.

The track loops through Hampankatta, PVS, Lalbagh, KPT, Kadri, Nanthoor, Panambur port and beach,
Sultan Battery, the Gurupura river, the Old Port, Mangaladevi and Town Hall. It follows the city's feel and rough
directions, not its exact roads or distances.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Gas |
| S / ↓ | Brake, reverse |
| A D / ← → | Steer |
| Space | Drift (fills nitro) |
| Shift | Nitro |
| R | Put the car back on the road |
| M | Mute |

A keyboard is needed; there are no touch controls.

## Why it stays smooth

Your car is simulated on your own computer, so steering never waits for the network. Other cars are drawn
a tenth of a second behind and blended between updates. If a computer struggles, the game lowers its
resolution instead of stuttering.
