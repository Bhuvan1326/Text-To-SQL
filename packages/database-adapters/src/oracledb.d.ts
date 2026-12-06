declare module "oracledb" {
  namespace oracledb {
    const OUT_FORMAT_OBJECT: number;
    const OUT_FORMAT_ARRAY: number;

    interface ExecuteOptions {
      outFormat?: number;
      autoCommit?: boolean;
      maxRows?: number;
      fetchArraySize?: number;
    }

    interface ResultMetadata {
      name: string;
      dbTypeName?: string;
      fetchType?: number;
    }

    interface Result<T> {
      rows?: T[];
      metaData?: ResultMetadata[];
      rowsAffected?: number;
    }

    interface Connection {
      execute<T = Record<string, unknown>>(
        sql: string,
        binds?: unknown[],
        options?: ExecuteOptions
      ): Promise<Result<T>>;
      close(): Promise<void>;
      rollback(): Promise<void>;
    }

    interface Pool {
      getConnection(): Promise<Connection>;
      close(drainTime?: number): Promise<void>;
    }

    interface PoolAttributes {
      user: string;
      password: string;
      connectString: string;
      poolMin?: number;
      poolMax?: number;
      poolIncrement?: number;
      poolTimeout?: number;
      queueTimeout?: number;
    }

    function createPool(attributes: PoolAttributes): Promise<Pool>;
  }

  export = oracledb;
}
