```
DON'T FORGET TO FORK 🍴 & STAR 🌟 OUR REPO🫠
```
---

> **CURRENT BOT VERSION ➜ `v2.0.0 ⚡`**
---

<a href="https://git.io/typing-svg">
  <img src="https://readme-typing-svg.demolab.com?font=Black+Ops+One&size=50&pause=1000&color=1BAFBAFF&center=true&width=1200&height=100&lines=HEY%20DEAR%20WELCOME;TOO%20ELITE-PRO-V2%20BOT%20REPO;MULTI%20DEVICE%20WHATSAPP%20BOT;CREATED%20BY%20EliteProTech" alt="Typing SVG" />
</a>


<p align="center">
  <a href="https://chat.whatsapp.com/E8STWOsLagiLgzAkhhliyQ">
    <img alt=Support weight="10" src="https://raw.githubusercontent.com/EliteProTech/ELITE-PRO-V2/main/lib/elitepropic.jpg"> 
    </p>
<p align="center"> 
    </p>
<p align="center">
  <a aria-label="Join our chats" href="https://chat.whatsapp.com/E8STWOsLagiLgzAkhhliyQ" target="_blank">
    <img alt="whatsapp" src="https://img.shields.io/badge/Join Group chat-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" />
    <a align="center">
  <a aria-label="Follow Channel" href="https://whatsapp.com/channel/0029VaXaqHII1rcmdDBBsd3g" target="_blank">
    <img alt="whatsapp" src="https://img.shields.io/badge/Follow Channel-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" />
</a>
<a aria-label="Chat me" href="https://t.me/eliteprotechs" target="_blank">
    <img alt="telegram" src="https://img.shields.io/badge/Telegram Group-24A1DE?style=for-the-badge&logo=telegram&logoColor=white" />
  </a>
</p>  
   
 ---
## FIRST FORK THE REPOSITORY
` CLICK THE FORK BUTTON BELOW `

<a href="https://github.com/EliteProTech/ELITE-PRO-V2/fork"><img title="ELITE-PRO-V2" src="https://img.shields.io/badge/FORK-BOT%20REPO-h?color=indigo&style=for-the-badge&logo=stackshare"></a>
  
## GET SESSION ID BELOW
> **FROM PAIRING WEB**

<a href='https://session.eliteprotech.site' target="_blank">
  <img alt='Pairing Code' src='https://img.shields.io/badge/Get%20Pairing%20Code-orange?style=for-the-badge&logo=opencv&logoColor=black'/>
</a>
<br> 


## DEPLOYMENT METHODS
- Set `SESSION_ID` in your host's environment variables or in a local `.env` file. The bot retrieves the credentials from `https://session.eliteprotech.site` when it starts.
- Set optional automation defaults in the host environment or `.env` file.

Boolean settings accept `true`/`false`, `1`/`0`, `yes`/`no`, and `on`/`off`. Values saved later by owner commands take precedence over environment defaults after restart.

Example `.env` values:

```env
SESSION_ID=your_session_id
CHATBOT_MODE=off
AUTO_VIEW_STATUS=false
AUTO_LIKE_STATUS=false
AUTO_LIKE_STATUS_EMOJIS=💚
AUTO_REACT=false
AUTO_REACT_EMOJIS=💚
AUTO_READ=false
AUTO_RECORDING=false
AUTO_TYPING=false
AUTO_RECORD_TYPE=false
```

Set chatbot mode with `.chatbot dm`, `.chatbot group`, `.chatbot all`, `.chatbot mention`, or `.chatbot off`. `dm` answers in private chats, `group` answers every group message, `all` answers in DMs and groups, and `mention` answers in groups when the bot is mentioned or someone replies to a bot message. Quoted text is included as context.

Leave a variable unset to use its built-in default. To return a setting to its environment default after an owner command has saved it, remove that setting's key from `settings.json` in the active data directory.

Bot settings, added owners, group settings, anti-call settings, and saved bank details use JSON files under `database/` by default. Set `BOT_DATA_DIR` to a persistent mounted directory to preserve those files across restarts.

Baileys keeps its local authentication and Signal key files in `session/`. `SESSION_ID` restores `creds.json` only; it does not restore the other Signal keys. On hosts with persistent storage, preserve the bot's `session/` directory across restarts. Ephemeral hosts may discard those local keys when replacing a dyno, even though the bot can reconnect from `SESSION_ID`.

The built-in health endpoint uses the host-provided `PORT` value (default `3000`); `/readyz` reports whether WhatsApp is connected.

---

## FOR PANEL DEPLOYMENT
- Click on **[DOWNLOAD](https://github.com/EliteProTech/ELITE-PRO-V2/archive/refs/heads/main.zip)** to get zip file🗃.
- Create a server on your panel
- Upload zip file 🗃️
- Unzip it and others
- Set the startup command to `npm start` (or `node index.js`).
---

## OTHER DEPLOYMENT PLATFORMS
- **Deploy on [Render](https://render.com)** ***Free***
- **Deploy on [Katabump](https://dashboard.katabump.com/auth/login)** ***Free***
- **Deploy on [Optiklink](https://optiklink.com/)** ***Free***
- **Deploy on [Heroku](https://dashboard.heroku.com/new?template=https://github.com/EliteProTech/ELITE-PRO-V2)** ***Paid***
- **Deploy on [EliteProTech-Host](https://eliteprotech-host.zone.id)** ***Free/Paid***
---

## FOR TERMUX/SSH/UBUNTU
```
Before inputting these commands in termux... You have to extract the bot file in your internal storage. (Downloads folder)

apt update && apt upgrade
pkg update && pkg upgrade
pkg install bash
pkg install git -y
pkg install nodejs -y 
pkg install ffmpeg -y 
pkg install wget
pkg install imagemagick -y
pkg install yarn
termux-setup-storage
cd /storage/emulated/0/Download/ELITE-PRO-V2-main
yarn install
npm start
```
---

## FOR STARTING TERMUX AGAIN
```
cd /storage/emulated/0/Download/ELITE-PRO-V2-main
npm start
```
---

## FOR 24/7 ACTIVATION TERMUX/SSH/UBUNTU
```
bash
npm i -g pm2 && pm2 start npm --name elite-pro-v2 -- start && pm2 save && pm2 logs
Paste this after the installation
```
On a VPS, configure PM2 to start after an operating-system reboot with `pm2 startup`, then run the command PM2 prints and `pm2 save`. On a hosting panel, use its startup and restart settings instead.
---

<p align="left">  
  <!-- Website -->
  <a href="https://eliteprotech.zone.id/" target="_blank" aria-label="ELITEPRO Website">  
    <img alt="ELITEPRO Website" src="https://img.shields.io/badge/ELITEPRO WEB-25D366?style=for-the-badge&logo=internetexplorer&logoColor=white" />  
  </a>  

  <!-- Other Repo -->
  <a href="https://github.com/EliteProTech/Elite-Pro-V1" target="_blank" aria-label="Other Repo">  
    <img alt="Other Repo" src="https://img.shields.io/badge/OTHER REPO-0E1241?style=for-the-badge&logo=github&logoColor=white" />  
  </a>  

  <!-- YouTube -->
  <a href="https://www.youtube.com/@eliteprotechs" target="_blank" aria-label="Subscribe on YouTube">  
    <img alt="YouTube Channel" src="https://img.shields.io/badge/Subscribe-FF0000?style=for-the-badge&logo=youtube&logoColor=white" />  
  </a>  
</p>

 --- 
- Star ⭐ repo if you like this bot.
