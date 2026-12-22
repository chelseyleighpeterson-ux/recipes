# Craveworthy recipes

A private recipe book. Save recipes from TikTok, Instagram and Facebook with the photo, ingredients, servings and steps. Sort them into breakfast, lunch, snack, dessert and dinner. Download any recipe as a PDF. It only opens with your own login.

There is nothing to install and no build step. You need three free accounts: GitHub, Supabase and Vercel.

## 1. Supabase (your database and login)

1. Go to supabase.com, sign up, and create a new project. Pick any name and a strong database password, and the region closest to you.
2. When it finishes, open **SQL Editor > New query**. Paste everything from `supabase.sql` and press **Run**. It should say "Success".
3. Open **Authentication > Sign In / Providers > Email** and turn **Confirm email** OFF. Save.
4. Open **Project Settings > API**. Keep this page open, you need the **Project URL** and the **anon public** key.

## 2. Put your two Supabase values in config.js

Open `config.js` and paste the Project URL and the anon key between the quotes. Save. (If you already uploaded to GitHub, you can edit the file there with the pencil icon and commit.)

## 3. GitHub

1. On github.com press **New repository**, name it `recipes`, set it to **Private**, and create it.
2. Press **uploading an existing file**. Drag in everything from this folder (index.html, config.js, sw.js, manifest.webmanifest, vercel.json, supabase.sql, README.md and the `icons` folder). Commit.

## 4. Vercel

1. Go to vercel.com and sign up with GitHub.
2. **Add New > Project**, pick your `recipes` repository, leave every setting as it is (Framework: Other, no build command) and press **Deploy**.
3. Open the link Vercel gives you.

## 5. Make your account, then lock the door

1. On your new site, type your email and a password, then tap **Create my account**.
2. Back in Supabase go to **Authentication > Sign In / Providers** and turn **Allow new users to sign up** OFF. Now nobody else can ever make an account.

## On your phone

- **iPhone:** open the site in Safari, tap Share, then **Add to Home Screen**.
- **Android:** open it in Chrome, tap the menu, then **Install app** or **Add to Home screen**. Once installed, **Craveworthy** shows up in the Share menu of TikTok, Instagram and Facebook. Tap it and the link and caption are filled in. You add the photo and the ingredients and steps, pick a category, and save.
- **iPhone has no share menu option for this.** Copy the link, screenshot the recipe, open your home screen icon and tap Add.

## Good to know

- Social apps do not let any website read their posts, so a link on its own cannot pull in the recipe. The screenshot is how the exact image is saved.
- Photos are stored in a public bucket under long random names inside your own folder. Nobody can browse the list, but anyone who is given an exact photo link can see that photo.
- Supabase's free plan pauses a project after about a week with no use. If it ever shows an error, open the Supabase dashboard and press **Restore**. Your recipes are kept.
- To back up, download recipes as PDFs.
