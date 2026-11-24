const fs = require("fs");
const path = require("path");
const { Client } = require("@notionhq/client");
const { NotionToMarkdown } = require("notion-to-md");

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const n2m = new NotionToMarkdown({ notionClient: notion });

const logDir = path.join(process.cwd(), "docs/log");
const imagesDir = path.join(process.cwd(), "docs/images");

let currentFilePrefix = "";
let imageIndex = 0;

// 이미지 다운로드 및 날짜별 폴더 저장
n2m.setCustomTransformer("image", async (block) => {
  const { image, id } = block;
  const imageUrl =
    image.type === "file" ? image.file.url : image.external?.url;

  if (!imageUrl) return "";

  imageIndex += 1;
  const caption = image.caption?.[0]?.plain_text || `image-${imageIndex}`;
  const urlPath = new URL(imageUrl).pathname;
  const ext = path.extname(urlPath) || ".png";

  const postImageDir = path.join(imagesDir, currentFilePrefix);
  if (!fs.existsSync(postImageDir)) {
    fs.mkdirSync(postImageDir, { recursive: true });
  }

  const imageFileName = `${imageIndex}${ext}`;
  const imageFilePath = path.join(postImageDir, imageFileName);

  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`이미지 다운로드 실패: ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    fs.writeFileSync(imageFilePath, Buffer.from(arrayBuffer));

    return `![${caption}](../images/${currentFilePrefix}/${imageFileName})`;
  } catch (error) {
    console.error(`이미지 저장 오류 (${id}):`, error.message);
    return `![${caption}](${imageUrl})`;
  }
});

// 로컬 docs/log/*.md에서 기존 notion_id와 last_edited_time 읽기
function loadLocalCache() {
  const cache = {};
  if (!fs.existsSync(logDir)) return cache;

  const files = fs.readdirSync(logDir).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const filePath = path.join(logDir, file);
    const content = fs.readFileSync(filePath, "utf8");

    const idMatch = content.match(/^notion_id:\s*"([^"]+)"/m);
    const editedMatch = content.match(/^last_edited_time:\s*"([^"]+)"/m);

    if (idMatch) {
      const prefix = file.replace(/\.md$/, "");
      cache[idMatch[1]] = {
        fileName: file,
        filePath,
        imageDir: path.join(imagesDir, prefix),
        lastEditedTime: editedMatch ? editedMatch[1] : null,
      };
    }
  }
  return cache;
}

async function syncNotionToMarkdown() {
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

  const localCache = loadLocalCache();

  const searchRes = await notion.search({
    filter: { value: "database", property: "object" },
  });

  const targetDb =
    searchRes.results.find(
      (db) => db.title?.[0]?.plain_text === "DB_github"
    ) || searchRes.results[0];

  if (!targetDb) {
    throw new Error("연결된 데이터베이스를 찾을 수 없습니다.");
  }

  // 생성일 오름차순 정렬 (같은 날짜 문서의 순번 일관성 유지)
  const response = await notion.databases.query({
    database_id: targetDb.id,
    sorts: [{ timestamp: "created_time", direction: "ascending" }],
  });

  const dateCount = {};
  let syncedCount = 0;
  let skippedCount = 0;

  for (const page of response.results) {
    const statusName = page.properties.Status?.status?.name;
    if (statusName !== "Published") continue;

    const titleProp =
      page.properties.Name || page.properties["이름"] || page.properties["제목"];
    const rawTitle = titleProp?.title?.[0]?.plain_text || "제목 없음";

    const customDate = page.properties.Date?.date?.start;
    const baseDate = (customDate || page.created_time).split("T")[0];

    dateCount[baseDate] = (dateCount[baseDate] || 0) + 1;
    currentFilePrefix =
      dateCount[baseDate] === 1
        ? baseDate
        : `${baseDate}-${dateCount[baseDate]}`;

    const fileName = `${currentFilePrefix}.md`;
    const cached = localCache[page.id];

    // 1. 수정 시각과 파일명이 모두 동일하면 건너뛰기
    if (
      cached &&
      cached.lastEditedTime === page.last_edited_time &&
      cached.fileName === fileName
    ) {
      skippedCount += 1;
      continue;
    }

    // 2. Date 속성이 바뀌어 이전 파일명이 달라진 경우 기존 파일 및 이미지 폴더 삭제
    if (cached && cached.fileName !== fileName) {
      if (fs.existsSync(cached.filePath)) fs.unlinkSync(cached.filePath);
      if (fs.existsSync(cached.imageDir)) {
        fs.rmSync(cached.imageDir, { recursive: true, force: true });
      }
    }

    // 3. 수정된 글의 기존 이미지 폴더를 초기화하여 삭제된 이미지 찌꺼기 제거
    const currentImageDir = path.join(imagesDir, currentFilePrefix);
    if (fs.existsSync(currentImageDir)) {
      fs.rmSync(currentImageDir, { recursive: true, force: true });
    }

    imageIndex = 0;
    const mdBlocks = await n2m.pageToMarkdown(page.id);
    const mdString = n2m.toMarkdownString(mdBlocks);

    const frontmatter = [
      "---",
      `title: "${rawTitle.replace(/"/g, '\\"')}"`,
      `date: "${baseDate}"`,
      `notion_id: "${page.id}"`,
      `last_edited_time: "${page.last_edited_time}"`,
      "---",
      "",
    ].join("\n");

    const filePath = path.join(logDir, fileName);
    fs.writeFileSync(filePath, frontmatter + (mdString.parent || ""), "utf8");
    syncedCount += 1;
    console.log(`Synced: docs/log/${fileName}`);
  }

  console.log(`완료 — 업데이트: ${syncedCount}개 / 변경 없음(스킵): ${skippedCount}개`);
}

syncNotionToMarkdown().catch((err) => {
  console.error(err);
  process.exit(1);
});