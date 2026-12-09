module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'GET required' });
  }

  try {
    const params = new URLSearchParams({
      action: 'parse',
      page: 'List of Aesthetics',
      prop: 'links',
      format: 'json',
      formatversion: '2',
      redirects: '1'
    });

    const response = await fetch(
      'https://aesthetics.fandom.com/api.php?' + params,
      {
        headers: {
          'User-Agent': 'RabbitHole/1.0 (editorial directory)'
        },
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      throw new Error('Wiki HTTP ' + response.status);
    }

    const data = await response.json();

    if (!Array.isArray(data.parse?.links)) {
      throw new Error('Directory unavailable');
    }

    const excluded = new Set([
      'List of Aesthetics',
      'Main Page',
      'Aesthetics Wiki',
      'Master Archive'
    ]);

    const names = [...new Set(
      data.parse.links
        .filter(x =>
          x.ns === 0 &&
          x.exists !== false &&
          !excluded.has(x.title)
        )
        .map(x => x.title)
    )].sort((a, b) => a.localeCompare(b));

    res.setHeader(
      'Cache-Control',
      's-maxage=86400, stale-while-revalidate=604800'
    );

    return res.json({
      total: names.length,
      names
    });

  } catch (error) {
    return res.status(502).json({
      error: error.message
    });
  }
};
