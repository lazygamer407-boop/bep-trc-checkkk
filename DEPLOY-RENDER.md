# 🚀 BEP20 + TRC20 USDT Monitor Bot — Render.com Deploy Guide (24/7 Free)

Yeh guide aapko step-by-step batayega ki apne Telegram bot ko Render.com par kaise deploy karein, taaki bot 24/7 chalta rahe — aapka PC/band hote hue bhi.

---

## 📋 Requirements

Before starting, aapke paas yeh 2 accounts hone chahiye (dono FREE hai):

1. ✅ **GitHub Account** → https://github.com/signup
2. ✅ **Render Account** → https://dashboard.render.com/register (GitHub se login karein, easy)

---

## 📦 Step 1: GitHub par Repo Create karein

### 1A. Pehle aapke local folder ko GitHub par push karein

Agar aapke paas Git installed hai toh:

```bash
# Project folder mein aayein
cd "C:\Users\pc\Downloads\bot bep and trc checker"

# Git init karein (agar nahi kiya abhi tak)
git init
git add .
git commit -m "Initial commit: BEP20 TRC20 USDT Monitor Bot"

# GitHub par jaake NAYA REPO banaayein (public/private — koi bhi chalega)
# Repo name: bep20-trc20-bot (ya kuch aur apne hisaab se)
# Repo create karne ke baad, unki commands neeche copy karke yaha run karein:

git remote add origin https://github.com/YOUR_GITHUB_USERNAME/bep20-trc20-bot.git
git branch -M main
git push -u origin main
```

### 1B. Agar Git nahi hai → GitHub Desktop use karein (SUPER EASY)

1. Download: https://desktop.github.com
2. Install + open → "File → Add Local Repository" → select your folder `bot bep and trc checker`
3. Publish repository button dabayein → naam daalein → publish!

---

## 🔌 Step 2: Render.com se GitHub Repo ko Connect karein

1. **https://dashboard.render.com** par login karein (GitHub se)
2. Top **+ New** button → click **Web Service**
3. **Connect a repository** section mein apna `bep20-trc20-bot` repo dhundhein → **Connect** par click
4. Ab settings page aayega, yeh EXACT values daalein:

| Field | Value (EXACT yahi daalein) |
|---|---|
| **Name** | `bep20-trc20-usdt-bot` (ya apna koi naam) |
| **Region** | `Singapore (Southeast Asia)` — India ke liye sabse fast |
| **Branch** | `main` |
| **Runtime** | `Node` |
| **Build Command** | `npm install` |
| **Start Command** | `node bot.js` |
| **Instance Type** | **Free** ($0/month — Unlimited for 750 hrs/mo) |

---

## 🔐 Step 3: Environment Variable (Bot Token) daalein

**YEH STEP BAHUT ZAROORI HAI — .env file Render par nahi jaayegi (gitignore mein hai)**

1. Settings page scroll neeche karein → **Environment** section milega
2. **Add Environment Variable** button par click karein
3. Yeh add karein:

| Key | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | `8952949159:AAHpkD1gSOEPDA7CX1F2L1Ff3ZZkf4kt5nQ` |

Optional: Agar polling speed badalni ho toh yeh bhi add kar sakte ho:
| Key | Value |
|---|---|
| `POLL_INTERVAL` | `15000` (15 seconds — default, yeh hi rakho) |

4. **Save Changes** dabayein

---

## ✅ Step 4: Deploy karein!

1. **Advanced** section mein kuch change **nahi** karna
2. Neeche **Create Web Service** button par click karein
3. Render automatically build + deploy shuru kar dega!
4. Build logs mein end mein yeh aana chahiye:
   ```
   Build succeeded
   Starting service with 'node bot.js'
   Starting bot...
   ✅ Telegram bot ready. Commands: /start /add /bulk /check /list /remove /removebulk /clear /help
   🔍 Polling every 15s for new transactions...
   ```

**🎉 BOT CHALU HO GAYA — 24/7 Render par!**

---

## 📲 Step 5: Telegram par Test karein

1. Telegram mein apne bot ko search karein
2. `/start` bhejein → welcome message aana chahiye
3. Koi address add karein:
   ```
   /add 0x55d398326f99059ff775485246999027b3197955
   ```
4. `/list` se verify karein address add hua ya nahi
5. `/check` bhejein — 2 PDFs aane chahiye!

---

## 🔧 Important Info

### 🆓 Free Tier Limits (Render)
- **512 MB RAM** (bot ke liye 128 MB bhi kaafi hai — easily chalega)
- **750 hours / month** → 31 days × 24 hrs = 744 hrs! Matlab **poora mahina 24/7 FREE**
- Koi credit card nahi chahiye free tier ke liye

### 🔄 Bot ko Restart / Logs kaise dekhein
- Render dashboard → apni service → **Logs** tab → live logs dikhenge
- **Manual Deploy** karna ho → **Manual Deploy → Deploy Latest Commit** button

### 🆕 Updates kaise push karein (Code change karne ke baad)
1. Local mein files change karein
2. Git push karein GitHub par:
   ```bash
   git add .
   git commit -m "Added new feature X"
   git push
   ```
3. Render **AUTOMATICALLY** naye code ko detect karke redeploy kar dega! (30 sec mein naya bot aa jayega)

### 💾 Data Persistence (IMPORTANT)
Render Free Tier mein **disk storage ephemeral** hai — matlab redeploy/restart par `data.json` delete ho jayega (monitored addresses gayab ho jayenge).

**Solution 3 tareeke se (best → worst):**

1. **🥇 BEST:** Render **Redis Add-on** (free 25MB) use karo ya external MongoDB/Postgres free tier — lekin iske liye code thoda badalna padega. Agar chahiye batayein.
2. **🥈 MEDIUM:** Apna list hamesha Telegram mein `/bulk` se paste kar sakte ho — bot restart ke baad seedha `/bulk` se addresses wapas add kar lo
3. **🥉 WORKAROUND:** Har naya code push karne se pehle Render ke shell/data folder se `data.json` ka backup le lo — ya bot mein `/list` se copy paste kar lo text mein save

---

## 🆘 Help / Error aaye to:

1. **Build failed?** Logs neeche se check karein — mostly package.json mein koi typo hoga
2. **Bot start nahi ho raha?** Environment variable `TELEGRAM_BOT_TOKEN` check karein — correctly paste kiya hai na?
3. **BSC RPC 403 errors?** Normal hai — bot automatically next RPC try karega, list mein 10+ nodes hain.

Enjoy your 24/7 BEP20 + TRC20 USDT Monitor Bot! 🎊
