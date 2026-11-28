import { describe, expect, it } from "vitest";
import { withoutLabParams } from "./lab-params";

describe("withoutLabParams", () => {
  it("drops the home lab's ?bg= and keeps the rest", () => {
    expect(withoutLabParams("/?bg=aurora")).toBe("/");
    expect(withoutLabParams("/tv?season=2&bg=wall")).toBe("/tv?season=2");
    expect(withoutLabParams("/tv?bg=lobby&do=shelf.want#seasons")).toBe("/tv?do=shelf.want#seasons");
    expect(withoutLabParams("/?bg=aurora#cast")).toBe("/#cast");
  });
  it("leaves other URLs alone, including a ?backdrop= (the movie / TV backdrop is not a param any more)", () => {
    expect(withoutLabParams("/movie/1")).toBe("/movie/1");
    expect(withoutLabParams("/tv/1?season=2#seasons")).toBe("/tv/1?season=2#seasons");
    expect(withoutLabParams("/?q=a%20b")).toBe("/?q=a%20b");
    expect(withoutLabParams("/movie/1?backdrop=morph")).toBe("/movie/1?backdrop=morph");
  });
});
