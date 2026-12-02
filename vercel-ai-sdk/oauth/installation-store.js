import { webApi } from '@slack/bolt';
import { del, get, list, put } from '@vercel/blob';

/**
 * @param {string} [enterpriseId]
 * @param {string} [teamId]
 * @param {boolean} [isEnterpriseInstall]
 * @returns {string}
 */
function installationDir(enterpriseId, teamId, isEnterpriseInstall) {
  const team = isEnterpriseInstall ? undefined : teamId;
  return `installations/${enterpriseId || 'none'}-${team || 'none'}`;
}

export class BlobInstallationStore {
  /**
   * @param {object} [options]
   * @param {{ put: typeof put, get: typeof get, del: typeof del, list: typeof list }} [options.blob]
   * @param {string} [options.fallbackBotToken]
   * @param {{ auth: { test: () => Promise<{ bot_id?: string, team_id?: string, user_id?: string }> } }} [options.client]
   */
  constructor({
    blob = { put, get, del, list },
    fallbackBotToken = process.env.SLACK_BOT_TOKEN,
    client = new webApi.WebClient(fallbackBotToken),
  } = {}) {
    /** @private */
    this._blob = blob;
    /** @private @type {string | undefined} */
    this._fallbackBotToken = fallbackBotToken;
    /** @private */
    this._client = client;
    /** @private @type {{ bot_id?: string, team_id?: string, user_id?: string } | undefined} */
    this._fallbackAuth = undefined;
  }

  /**
   * @param {import('@slack/bolt').Installation} installation
   * @returns {Promise<void>}
   */
  async storeInstallation(installation) {
    const dir = installationDir(installation.enterprise?.id, installation.team?.id, installation.isEnterpriseInstall);
    const body = JSON.stringify(installation);
    await this._write(`${dir}/app-latest.json`, body);
    if (installation.user?.id) {
      await this._write(`${dir}/user-${installation.user.id}-latest.json`, body);
    }
  }

  /**
   * @param {import('@slack/bolt').InstallationQuery<boolean>} query
   * @returns {Promise<import('@slack/bolt').Installation>}
   */
  async fetchInstallation(query) {
    const dir = installationDir(query.enterpriseId, query.teamId, query.isEnterpriseInstall);
    const installation = await this._read(`${dir}/app-latest.json`);
    if (!installation) {
      return /** @type {any} */ ({ bot: await this._fetchFallbackBot(query) });
    }
    if (query.userId && installation.user.id !== query.userId) {
      const userInstallation = await this._read(`${dir}/user-${query.userId}-latest.json`);
      installation.user = userInstallation?.user ?? { id: installation.user.id, token: undefined, scopes: undefined };
    }
    return installation;
  }

  /**
   * @param {import('@slack/bolt').InstallationQuery<boolean>} query
   * @returns {Promise<void>}
   */
  async deleteInstallation(query) {
    const dir = installationDir(query.enterpriseId, query.teamId, query.isEnterpriseInstall);
    const prefix = query.userId ? `${dir}/user-${query.userId}-` : `${dir}/`;
    const { blobs } = await this._blob.list({ prefix });
    if (blobs.length > 0) {
      await this._blob.del(blobs.map((b) => b.pathname));
    }
  }

  /**
   * @private
   * @param {import('@slack/bolt').InstallationQuery<boolean>} query
   * @returns {Promise<{ id?: string, token: string, userId?: string }>}
   */
  async _fetchFallbackBot(query) {
    if (!this._fallbackBotToken) {
      throw new Error('No installation found and no fallback bot token configured');
    }
    if (!this._fallbackAuth) {
      this._fallbackAuth = await this._client.auth.test();
    }
    if (this._fallbackAuth.team_id !== query.teamId) {
      throw new Error(`No installation found and SLACK_BOT_TOKEN belongs to another team (team_id: ${query.teamId})`);
    }
    console.warn(`No installation found (team_id: ${query.teamId}); falling back to SLACK_BOT_TOKEN`);
    return {
      id: this._fallbackAuth.bot_id,
      token: this._fallbackBotToken,
      userId: this._fallbackAuth.user_id,
    };
  }

  /**
   * @private
   * @param {string} pathname
   * @param {string} body
   * @returns {Promise<void>}
   */
  async _write(pathname, body) {
    await this._blob.put(pathname, body, {
      access: 'private',
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: 'application/json',
    });
  }

  /**
   * @private
   * @param {string} pathname
   * @returns {Promise<import('@slack/bolt').Installation | null>}
   */
  async _read(pathname) {
    const result = await this._blob.get(pathname, { access: 'private', useCache: false });
    if (result?.statusCode !== 200) return null;
    return await new Response(result.stream).json();
  }
}
