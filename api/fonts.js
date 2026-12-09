
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET required" });
  }

  const key = process.env.GOOGLE_FONTS_API_KEY;

  if (!key) {
    return res.status(500).json({
      error: "Google Fonts API key missing"
    });
  }

  try {
    const url = new URL(
      "https://www.googleapis.com/webfonts/v1/webfonts"
    );

    url.searchParams.set("key", key);
    url.searchParams.set("sort", "popularity");

    const response = await fetch(url, {
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return res.status(502).json({
        error: "Google Fonts HTTP " + response.status
      });
    }

    const data = await response.json();

    const fonts = data.items.map(font => ({
      family: font.family,
      category: font.category,
      variants: font.variants,
      subsets: font.subsets
    }));

    res.setHeader(
      "Cache-Control",
      "s-maxage=86400, stale-while-revalidate=3600"
    );

    return res.json({
      total: fonts.length,
      fonts
    });

  } catch (error) {
    return res.status(502).json({
      error: "Unable to retrieve font catalog"
    });
  }
};
