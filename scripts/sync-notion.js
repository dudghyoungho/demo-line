const fs = require("fs");
const path = require("path");
const { Client } = require("@notionhq/client");
const { NotionToMarkdown } = require("notion-to-md");

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const n2m = new NotionToMarkdown({ notionClient: notion });
const databaseId = process.env.NOTION_DATABASE_ID;

// 저장 폴더 경로 (폴더명이 doc이라면 "docs/log", "docs/images"를 "doc/log", "doc/images"로 수정)
const logDir = path.join(process.cwd(), "docs/log");
const imagesDir = path.join(process.cwd(), "docs/images");

let currentFilePrefix = "";
let imageIndex = 0;

// 본문 이미지를 다운로드해 images 폴더에 저장하고 상대 경로로 변환
n2m.setCustomTransformer("image", async (block) => {
  const { image, id } = block;
  const imageUrl =
    image.type === "file" ? image.file.url : image.external?.url;

  if (!imageUrl) return "";

  imageIndex += 1;
  const caption = image.caption?.[0]?.plain_text || `image-${imageIndex}`;
  const urlPath = new URL(imageUrl).pathname;
  const ext = path.extname(urlPath) || ".png";

  const imageFileName = `${currentFilePrefix}-${imageIndex}${ext}`;
  const imageFilePath = path.join(imagesDir, imageFileName);

  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`이미지 다운로드 실패: ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    fs.writeFileSync(imageFilePath, Buffer.from(arrayBuffer));

    return `![${caption}](../images/${imageFileName})`;
  } catch (error) {
    console.error(`이미지 저장 오류 (${id}):`, error.message);
    return `![${caption}](${imageUrl})`;
  }
});

async function syncNotionToMarkdown() {
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

  const response = await notion.databases.query({
    database_id: databaseId,
  });

  console.log(`DB에서 조회된 전체 행 수: ${response.results.length}개`);

  const dateCount = {};

  for (const page of response.results) {
    const statusName = page.properties.Status?.status?.name;
    const titleProp =
      page.properties.Name || page.properties["이름"] || page.properties["제목"];
    const rawTitle = titleProp?.title?.[0]?.plain_text || "제목 없음";

    console.log(`- 문서: "${rawTitle}" | Status 값: "${statusName}"`);

    if (statusName !== "Published") continue;

    const customDate = page.properties.Date?.date?.start;
    const baseDate = (customDate || page.created_time).split("T")[0];

    dateCount[baseDate] = (dateCount[baseDate] || 0) + 1;
    currentFilePrefix =
      dateCount[baseDate] === 1
        ? baseDate
        : `${baseDate}-${dateCount[baseDate]}`;
    imageIndex = 0;

    const fileName = `${currentFilePrefix}.md`;
    const mdBlocks = await n2m.pageToMarkdown(page.id);
    const mdString = n2m.toMarkdownString(mdBlocks);

    const frontmatter = [
      "---",
      `title: "${rawTitle.replace(/"/g, '\\"')}"`,
      `date: "${baseDate}"`,
      `notion_id: "${page.id}"`,
      "---",
      "",
    ].join("\n");

    const filePath = path.join(logDir, fileName);
    fs.writeFileSync(filePath, frontmatter + (mdString.parent || ""), "utf8");
    console.log(`Synced: docs/log/${fileName}`);
  }
}

syncNotionToMarkdown().catch((err) => {
  console.error(err);
  process.exit(1);
});