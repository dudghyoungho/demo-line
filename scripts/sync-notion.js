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

  // 1. 통합 앱(notion_github)에 연결된 실제 데이터베이스 자동 검색
  const searchRes = await notion.search({
    filter: { value: "database", property: "object" },
  });

  console.log(`연결된 데이터베이스 수: ${searchRes.results.length}개`);
  for (const db of searchRes.results) {
    const dbTitle = db.title?.[0]?.plain_text || "(제목 없음)";
    console.log(`- 발견된 DB: "${dbTitle}" | 실제 ID: ${db.id}`);
  }

  // 이름이 DB_github인 데이터베이스 선택 (없으면 첫 번째 연결된 DB 사용)
  const targetDb =
    searchRes.results.find(
      (db) => db.title?.[0]?.plain_text === "DB_github"
    ) || searchRes.results[0];

  if (!targetDb) {
    throw new Error(
      "연결된 데이터베이스가 0개입니다. DB_github 우측 상단 ··· > Connections에서 notion_github를 연결했는지 확인하세요."
    );
  }

  // 2. 찾은 실제 데이터베이스 ID로 페이지 조회
  const response = await notion.databases.query({
    database_id: targetDb.id,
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
