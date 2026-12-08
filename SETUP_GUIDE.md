# Zynx AI (Powered by JANGID CUTS) — Complete ₹0 Step-by-Step Setup Guide (Samsung Galaxy Tab A9+ APK)

Is guide ko step-by-step follow karo — koi coding knowledge nahi chahiye aur **₹0 kharch** aayega (kisi bhi step mein credit/debit card nahi dalna hai).

---

## Step 1: Free Permanent Database Banao (Neon — ₹0, 2 Min)
Taaki aapka whitelist, AI memory, logo, aur YouTube/Instagram logins kabhi delete na hon:
1. Browser mein kholo: **https://neon.tech** → **Sign Up** (apne Gmail `jangidcuts@gmail.com` se free account banao).
2. Ek project banao (naam kuch bhi rakh lo jaise `viralclip-db`).
3. Dashboard par **"Connection String"** dikhega (kuch aisa: `postgresql://neondb_owner:...@ep-xxxx.aws.neon.tech/neondb?sslmode=require`).
4. Usse **Copy** karke Notepad mein save kar lo. *(Yeh aapka `DATABASE_URL` hai)*.

---

## Step 2: Free 24/7 Cloud Server Deploy Karo (Hugging Face Spaces — ₹0, 3 Min)
Yahan aapka AI, FFmpeg video cutting, aur auto-posting 24/7 bina PC ke chalega:
1. Browser mein kholo: **https://huggingface.co/join** → free account banao.
2. Top-right **Profile icon → "+ New Space"** par click karo.
3. Fill karo:
   - **Space name:** `viralclip-ai` (ya apni pasand ka naam)
   - **Select Space SDK:** **Docker** → **Blank**
   - **Hardware:** **CPU basic · 2 vCPU · 16 GB RAM · FREE**
   - **Visibility:** **Private** (recommended, taaki kisi ko aapka space page na dikhe — API fir bhi chalegi!) ya Public. *(Note: Instagram Graph API ko video URL fetch karne ke liye Space URL publicly reachable hona zaroori hota hai, isliye Space ko **Public** rakhna zaroori hai — chinta mat karo, app ke andar bina aapke Gmail Whitelist ke koi login nahi kar sakta!)*
4. **Create Space** dabao.
5. Is folder (`GTA Ai Automation`) ki saari files (`Dockerfile`, `README.md`, `backend/`, `frontend/`) us Space ke **Files → "+ Add file" → "Upload files"** se upload kar do (ya Git push kar do).
6. Space ban jaane par uska direct URL note kar lo:  
   `https://<aapka-hf-username>-viralclip-ai.hf.space`  
   *(Space page ke top-right ⋮ menu → "Embed this Space" mein exact `.hf.space` link dikh jata hai)*.

---

## Step 3: Google Cloud Console Setup (Login + 1-Click YouTube — Same `jangidcuts@gmail.com`)
Naya Gmail nahi banana hai — same `jangidcuts@gmail.com` se kaam ho jayega:
1. Kholo: **https://console.cloud.google.com** (`jangidcuts@gmail.com` se login).
2. Top dropdown se **"New Project"** banao (naam: `ViralClip-Android-App`).
3. Left menu → **APIs & Services → Library** → search karo **YouTube Data API v3** → **Enable** dabao.
4. Left menu → **APIs & Services → OAuth consent screen**:
   - User Type: **External** → Create.
   - App Name: `ViralClip AI`, User support email: `jangidcuts@gmail.com`, Developer email: `jangidcuts@gmail.com`.
   - **Scopes** mein add karo: `openid`, `email`, `profile`, `youtube.upload`, `youtube.readonly`.
   - **Test users** mein add karo: `jangidcuts@gmail.com` aur apne 1-2 friends ki Gmail (taaki woh log bhi login & YouTube connect kar sakein!).
5. Left menu → **APIs & Services → Credentials → "+ Create Credentials" → "OAuth client ID"**:
   - Application type: **Web application**
   - **Authorized redirect URIs** mein yeh **2 exact links** add karo (apne Hugging Face URL ke saath):
     - `https://<aapka-hf-username>-viralclip-ai.hf.space/api/auth/google/callback`
     - `https://<aapka-hf-username>-viralclip-ai.hf.space/api/oauth/youtube/callback`
6. Create dabate hi aapko **Client ID** (`GOOGLE_CLIENT_ID`) aur **Client Secret** (`GOOGLE_CLIENT_SECRET`) mil jayenge — copy kar lo!

---

## Step 4: Meta / Instagram Setup (1-Click Instagram Reels Connect)
1. Kholo: **https://developers.facebook.com/apps**
2. Same account se **"Create App"** → Use case: **Other / Authenticate and request data from users with Facebook Login** (Business/Consumer) → App banao. *(Ya apna purana Meta App bhi use kar sakte ho).*
3. App Dashboard → **Facebook Login → Settings** → **Valid OAuth Redirect URIs** mein add karo:
   - `https://<aapka-hf-username>-viralclip-ai.hf.space/api/oauth/instagram/callback`
4. **App Settings → Basic** se **App ID** (`META_APP_ID`) aur **App Secret** (`META_APP_SECRET`) copy karo.
5. Agar friends ka Instagram connect karwana ho toh **App Roles → Roles → Add People → Instagram Testers / Testers** mein unka account add kar dena (aur dhyan rahe Instagram account **Creator/Business** hona chahiye aur ek Facebook Page se linked hona chahiye).

---

## Step 5: Hugging Face Space mein Keys Save Karna (Secrets)
1. Apne Hugging Face Space par jao → **Settings → Variables and secrets**.
2. Neeche diye gaye **Secrets** add karo:
   - `ADMIN_EMAIL` = `jangidcuts@gmail.com`
   - `PUBLIC_BASE_URL` = `https://<aapka-hf-username>-viralclip-ai.hf.space`
   - `DATABASE_URL` = *(Step 1 wala Neon PostgreSQL link)*
   - `APP_JWT_SECRET` = *(koi bhi 40+ character random password)*
   - `APP_FERNET_KEY` = *(ek valid Fernet key — `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` se ya main chat mein de dunga)*
   - `GOOGLE_CLIENT_ID` = *(Step 3 se)*
   - `GOOGLE_CLIENT_SECRET` = *(Step 3 se)*
   - `META_APP_ID` = *(Step 4 se)*
   - `META_APP_SECRET` = *(Step 4 se)*
3. Save karte hi Space automatic build hokar **Running** ho jayega!

---

## Step 6: Samsung Galaxy Tab A9+ ke liye Android `.apk` Download Karna (₹0)
1. **https://github.com** par free account banao aur ek **Private Repository** create karo (naam: `viralclip-ai`).
2. Is poore folder (`GTA Ai Automation`) ko us GitHub repo mein upload/push karo.
3. GitHub repo par **Actions** tab kholo → **"Build Android APK"** workflow automatic chalega (~3–4 minute lega).
3. Complete hone par us workflow run ke neeche **Artifacts → `Zynx-AI-Android-APK`** par click karke `.zip` download karo, unzip karo → aapko **`app-debug.apk`** mil jayega!
5. Apne **Samsung Galaxy Tab A9+** par `app-debug.apk` transfer karke install karo ("Install unknown apps" allow karke).

---

## Step 7: App Chalana & Friends ko Access Dena
1. Tablet par **Zynx AI** app kholo → **Server URL** mein apna Hugging Face link paste karo:  
   `https://<aapka-hf-username>-viralclip-ai.hf.space`
2. **Continue with Google** dabao (ya **Create a new account** se apna Name + Gmail + Password banao) → `jangidcuts@gmail.com` se login karo.
3. **Settings** tab mein:
   - Apni **free Gemini API Key** (`aistudio.google.com/apikey`) paste karo.
   - **1-Click Connect YouTube** aur **1-Click Connect Instagram** dabao.
   - Apna **Logo** upload karo, **Logo Position**, **Caption Style**, **Layout (9:16 Blur / Split Facecam)** set karke **Save Default Settings** dabao.
4. **Admin** tab (sirf aapko dikhega!) mein jaakar apne 1-2 friends ka Gmail **Grant App Access** se add kar do — unhe `.apk` aur Server URL bhej do, woh apne accounts se 1-click connect kar lenge!
