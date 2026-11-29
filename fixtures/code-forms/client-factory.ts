  /**
   * Hosts where the secret occurred: a row = a host, folded from the secret's records
   * on it. Row labels come only for an expanded group
   * (`secretId`/`rawSecret`), otherwise they are empty.
   *
   * Wire route: `'LIST_HOSTS_BY_SECRET'`
   * (VaultRoute.LIST_HOSTS_BY_SECRET).
   *
   * @param params - Input {@link IListHostsBySecretInput}: `teamId`,
   * `userId`, `page`, `size`, `secretId` (preferably) or `rawSecret`,
   * listing filters.
   *
   * @returns The answer {@link IListHostsBySecretOutput} (`items`, `totalItems` is
   * the number of hosts, `page`, `size`) OR `ClientError` as a value: the promise is never
   * rejected. Error kinds:
   * ```typescript
   * VALIDATION            // 422: the input did not pass the schema
   * INTERNAL_SERVER_ERROR // 500: storage failure; the label service is unavailable with labelFilter set; connection drop, wait ceiling
   * ```
   *
   * @example
   * ```typescript
   * const result = await client.vault.listHostsBySecret({
   *   teamId: 3,
   *   userId: 1,
   *   page: 0,
   *   size: 20,
   *   secretId: '24e45e7f5fe0b41140284afaf0c792a2ad28b6ae095f5bc4f6d29c8b70ceed39',
   * });
   * ```
   */
  public abstract listHostsBySecret(
    params: IListHostsBySecretInput,
  ): Promise<IListHostsBySecretOutput | ClientError>;
