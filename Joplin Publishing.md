# Publishing Tree Panel to Joplin's plugin directory

You don't publish from inside Joplin. Joplin's plugin directory (https://joplinapp.org/plugins/ and the search in Tools > Options > Plugins) is built automatically from **npm**. Once the package is on npm, Joplin picks it up, usually within a few hours. There is no form to fill in and no review request to open.

## What Joplin checks

This project already meets all of these:

| Requirement | Where | Value |
| --- | --- | --- |
| Package name starts with `joplin-plugin-` | `package.json` `name` | `joplin-plugin-tree-panel` |
| Keywords include `joplin-plugin` | `package.json` `keywords` | yes |
| The built plugin is in the package | `package.json` `files` | `["publish"]`, holding `real.ursus-tree.panel.jpl` and `.json` |
| Same version in both files | `package.json` and `src/manifest.json` `version` | `1.0.0` |

**These can't be changed after the first publish:**

- Plugin id `real.ursus-tree.panel` in `src/manifest.json`. It also sets the plugin page address: https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/
- npm package name `joplin-plugin-tree-panel`

## First release

### 1. Install Node.js and npm

Install them from https://nodejs.org or your package manager, then check:

```
node -v
npm -v
```

### 2. Commit and push the code

The build records the current git commit in `publish/*.json`, so commit first:

```
git add -A
git commit -m "Tree Panel 1.0.0"
git push
```

### 3. Build and test

```
npm ci
npm test
npm run dist
```

Install `publish/real.ursus-tree.panel.jpl` in Joplin (Tools > Options > Plugins > gear icon > Install from file), restart Joplin and check that it works.

### 4. Log in to npm

Create an account at https://www.npmjs.com/signup if you don't have one, then:

```
npm login
```

### 5. Check what will be uploaded

```
npm publish --dry-run
```

The list should contain only `package.json`, `README.md`, `LICENSE` and the two files in `publish/`.

### 6. Publish

```
npm publish
```

This runs `npm run dist` before uploading (the `prepare` script). If your npm account uses two-factor authentication, npm asks for a code.

### 7. Wait

Joplin's plugin directory checks npm about every 30 minutes. The plugin usually appears within a few hours at https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/ and in Joplin's plugin search under "Tree Panel".

If it doesn't appear within a day, check the requirements table above.

### 8. Optional: GitHub release

On GitHub, go to Releases > Draft a new release:

- **Tag:** type `v1.0.0` and choose "Create new tag: v1.0.0 on publish". Target: `main`. A published release must have a tag.
- **Title and notes:** as written for the release.
- **Attach:** `publish/real.ursus-tree.panel.jpl`, for people who install from file.

## Updates

1. Make and test the changes.
2. Bump the version (this updates `package.json` and `src/manifest.json` together):

   ```
   npm run updateVersion
   ```

   That raises the last number (1.0.0 to 1.0.1). For new features, set the middle number by hand in both files instead (1.0.0 to 1.1.0).
3. Commit, push, then publish:

   ```
   git commit -am "Tree Panel 1.0.1"
   git push
   npm publish
   ```

npm refuses to publish a version that already exists. Joplin offers the update to existing users automatically.

## Optional: screenshots and promo tile

They show on the plugin's page in the directory. Add them to `src/manifest.json`, with paths relative to the repository root:

```json
"screenshots": [
  { "src": "screenshots/tree.png", "label": "Notebooks and notes in one tree" }
],
"promo_tile": { "src": "screenshots/promo.png", "label": "Tree Panel" }
```

- Screenshots: PNG or JPG files committed to the repository. They only show if `repository_url` points to GitHub, which it does.
- Promo tile: 440 × 280 px, PNG or JPG, no transparency.

## If something goes wrong

- **Wrong version published:** don't unpublish. Fix it and publish the next version. npm never allows a version number to be reused.
- **"You do not have permission to publish":** the package name is taken by someone else, or you aren't logged in (`npm whoami`).
- **Build fails during `npm publish`:** run `npm ci` and `npm run dist` first and fix the error shown.
