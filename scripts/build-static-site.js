const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ffmpegPath = require('ffmpeg-static');

const projectRoot = path.resolve(__dirname, '..');
const outputDirectory = path.join(projectRoot, 'dist');
const fontDirectory = path.join(outputDirectory, 'assets', 'fonts');
const webPublicDirectory = path.join(projectRoot, 'web', 'public');
const pagesDirectory = path.join(projectRoot, 'site-pages');
const videoSourceDirectory = path.join(projectRoot, 'videos');
const videoOutputDirectory = path.join(outputDirectory, 'videos');
const ashleyVideoSourceDirectory = path.join(projectRoot, 'ashleyVideos');
const ashleyVideoOutputDirectory = path.join(outputDirectory, 'ashleyVideos');

function findHtmlPages(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return findHtmlPages(entryPath);
      }

      return entry.isFile() && path.extname(entry.name).toLowerCase() === '.html'
        ? [entryPath]
        : [];
    })
    .sort((left, right) => left.localeCompare(right));
}

function buildVideoCatalog(sourceDirectory, destinationDirectory, publicPath, requireVideos) {
  const videoFiles = fs.existsSync(sourceDirectory)
    ? fs.readdirSync(sourceDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && ['.mp4', '.mov'].includes(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right))
    : [];

  // A site build should still succeed when a video folder is empty or not present.
  // The page will show its empty-state message until videos are added.
  if (videoFiles.length > 0 && !ffmpegPath) {
    throw new Error('Video files were found, but ffmpeg-static did not provide an ffmpeg binary for this platform.');
  }

  fs.rmSync(destinationDirectory, { recursive: true, force: true });
  fs.mkdirSync(destinationDirectory, { recursive: true });

  const seenIds = new Set();
  const videos = videoFiles.map((fileName) => {
    const sourcePath = path.join(sourceDirectory, fileName);
    const baseName = path.parse(fileName).name;
    const id = baseName
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    if (!id || seenIds.has(id)) {
      throw new Error(`Video filename "${fileName}" has an empty or duplicate video ID.`);
    }
    seenIds.add(id);

    const title = baseName
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    const outputFileName = `${baseName}.mp4`;
    const outputPath = path.join(destinationDirectory, outputFileName);

    execFileSync(ffmpegPath, [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', sourcePath,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '23',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outputPath,
    ], { stdio: 'inherit' });

    return {
      id,
      title,
      src: `${publicPath}/${encodeURIComponent(outputFileName)}`,
    };
  });

  fs.writeFileSync(
    path.join(destinationDirectory, 'videos.json'),
    `${JSON.stringify(videos, null, 2)}\n`,
  );

  return videos;
}

const videos = buildVideoCatalog(
  videoSourceDirectory,
  videoOutputDirectory,
  '/videos',
  true,
);
const ashleyVideos = buildVideoCatalog(
  ashleyVideoSourceDirectory,
  ashleyVideoOutputDirectory,
  '/ashleyVideos',
  false,
);

fs.mkdirSync(fontDirectory, { recursive: true });
fs.cpSync(webPublicDirectory, outputDirectory, { recursive: true });
const adsFile = path.join(projectRoot, 'ads.txt');
if (fs.existsSync(adsFile)) {
  fs.copyFileSync(adsFile, path.join(outputDirectory, 'ads.txt'));
}

const pages = findHtmlPages(pagesDirectory);
fs.rmSync(path.join(outputDirectory, 'Ashley.html'), { force: true });
for (const page of pages) {
  const relativePath = path.relative(pagesDirectory, page);
  const outputPath = path.join(outputDirectory, relativePath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  let html = fs.readFileSync(page, 'utf8');
  if (relativePath === 'ethan.html') {
    const catalogPlaceholder = '<script id="video-catalog" type="application/json">[]</script>';
    if (!html.includes(catalogPlaceholder)) {
      throw new Error('The Ethan page is missing its video catalog placeholder.');
    }

    const catalogJson = JSON.stringify(videos).replace(/</g, '\\u003c');
    html = html.replace(
      catalogPlaceholder,
      `<script id="video-catalog" type="application/json">${catalogJson}</script>`,
    );
  }
  if (relativePath === 'ashley.html') {
    const catalogPlaceholder = '<script id="ashley-video-catalog" type="application/json">[]</script>';
    if (!html.includes(catalogPlaceholder)) {
      throw new Error('The Ashley page is missing its video catalog placeholder.');
    }

    const catalogJson = JSON.stringify(ashleyVideos).replace(/</g, '\\u003c');
    html = html.replace(
      catalogPlaceholder,
      `<script id="ashley-video-catalog" type="application/json">${catalogJson}</script>`,
    );
  }

  fs.writeFileSync(outputPath, html);
}

for (const page of ['policy', 'support']) {
  const sourcePage = path.join(pagesDirectory, `${page}.html`);
  if (!fs.existsSync(sourcePage)) {
    continue;
  }

  const pageDirectory = path.join(outputDirectory, page);
  fs.mkdirSync(pageDirectory, { recursive: true });
  fs.copyFileSync(
    sourcePage,
    path.join(pageDirectory, 'index.html'),
  );
}

for (const font of ['OpenSans-Regular.ttf', 'OpenSans-Bold.ttf']) {
  const fontSource = path.join(projectRoot, 'assets', 'fonts', font);
  if (fs.existsSync(fontSource)) {
    fs.copyFileSync(fontSource, path.join(fontDirectory, font));
  }
}
