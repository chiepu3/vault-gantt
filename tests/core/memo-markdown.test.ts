import { describe, it, expect } from "vitest";
import { asEmbedLink, findImageEmbeds, hasEmbed, needsMarkdown, pastedImageName, setImageWidth, toggleTaskMarker } from "../../src/core/memo-markdown";

describe("needsMarkdown", () => {
  it("is false for plain text", () => {
    for (const text of ["ただのメモ", "明日 10:00 に会議\n資料を用意", "a = b + c", "価格は 100円", "1.5倍にする"]) expect(needsMarkdown(text), text).toBe(false);
  });
  it("is true for Markdown syntax", () => {
    for (const text of ["**太字**", "a_b", "`code`", "[[リンク]]", "# 見出し", "> 引用", "- 項目", "* 項目", "1. 一つ目", "~~消す~~", "==強調==", "a | b", "https://example.com", "前\n  - 入れ子", "![[a.png]]", "- [ ] 作業"]) expect(needsMarkdown(text), text).toBe(true);
  });
});

describe("findImageEmbeds / hasEmbed", () => {
  it("finds wikilink and markdown image embeds in order and skips other embeds", () => {
    const text = "![[a.png]] x ![alt](b.jpg) ![[note]] ![[doc.pdf]] ![[C.WEBP|50]] ![](https://x/y)";
    expect(findImageEmbeds(text).map((e) => text.slice(e.start, e.end))).toEqual(["![[a.png]]", "![alt](b.jpg)", "![[C.WEBP|50]]", "![](https://x/y)"]);
    expect(hasEmbed("![[note]]")).toBe(true);
    expect(hasEmbed("[[note]]")).toBe(false);
  });
  it("ignores embeds in code spans and fenced blocks", () => {
    const text = "`![[a.png]]`\n```\n![[b.png]]\n```\n~~~md\n![](c.png)\n~~~\n![[d.png]]";
    expect(findImageEmbeds(text).map((e) => text.slice(e.start, e.end))).toEqual(["![[d.png]]"]);
    expect(hasEmbed("`![[a.png]]`")).toBe(false);
  });
});

describe("setImageWidth", () => {
  it("rewrites wikilink widths", () => {
    expect(setImageWidth("![[a.png]]", 0, 200)).toBe("![[a.png|200]]");
    expect(setImageWidth("![[a.png|100]]", 0, 200)).toBe("![[a.png|200]]");
    expect(setImageWidth("![[a.png|100x50]]", 0, 200)).toBe("![[a.png|200]]");
    expect(setImageWidth("![[a.png|説明]]", 0, 200)).toBe("![[a.png|説明|200]]");
    expect(setImageWidth("![[a.png|説明|100]]", 0, 200.4)).toBe("![[a.png|説明|200]]");
  });
  it("rewrites markdown widths", () => {
    expect(setImageWidth("![alt](a.png)", 0, 120)).toBe("![alt|120](a.png)");
    expect(setImageWidth("![alt|50](a.png)", 0, 120)).toBe("![alt|120](a.png)");
    expect(setImageWidth("![](a b.png)", 0, 120)).toBe("![|120](a b.png)");
  });
  it("maps the Nth embed, leaving the rest alone", () => {
    const text = "前 ![[a.png]] 中 ![b](b.png) 後 ![[c.png|9]]";
    expect(setImageWidth(text, 1, 80)).toBe("前 ![[a.png]] 中 ![b|80](b.png) 後 ![[c.png|9]]");
    expect(setImageWidth(text, 2, 80)).toBe("前 ![[a.png]] 中 ![b](b.png) 後 ![[c.png|80]]");
    expect(setImageWidth(text, 3, 80)).toBeNull();
  });
  it("skips embeds inside code when counting", () => {
    expect(setImageWidth("`![[a.png]]` ![[b.png]]", 0, 50)).toBe("`![[a.png]]` ![[b.png|50]]");
  });
});

describe("toggleTaskMarker", () => {
  it("toggles the Nth task", () => {
    const text = "- [ ] a\n  - [x] b\n1. [ ] c";
    expect(toggleTaskMarker(text, 0)).toBe("- [x] a\n  - [x] b\n1. [ ] c");
    expect(toggleTaskMarker(text, 1)).toBe("- [ ] a\n  - [ ] b\n1. [ ] c");
    expect(toggleTaskMarker(text, 2)).toBe("- [ ] a\n  - [x] b\n1. [x] c");
    expect(toggleTaskMarker(text, 3)).toBeNull();
  });
  it("ignores code blocks and non-tasks", () => {
    expect(toggleTaskMarker("```\n- [ ] no\n```\n- [link](x)\n- [ ] yes", 0)).toBe("```\n- [ ] no\n```\n- [link](x)\n- [x] yes");
  });
});

describe("pastedImageName / asEmbedLink", () => {
  it("names like Obsidian", () => {
    expect(pastedImageName("image/png", new Date(2026, 0, 2, 3, 4, 5))).toBe("Pasted image 20260102030405.png");
    expect(pastedImageName("image/jpeg", new Date(2026, 11, 12, 13, 14, 15))).toBe("Pasted image 20261212131415.jpg");
    expect(pastedImageName("application/x", new Date(2026, 0, 1))).toMatch(/\.png$/);
  });
  it("makes links embeds", () => {
    expect(asEmbedLink("[[a.png]]")).toBe("![[a.png]]");
    expect(asEmbedLink("![[a.png]]")).toBe("![[a.png]]");
    expect(asEmbedLink("[a](a.png)")).toBe("![a](a.png)");
  });
});
