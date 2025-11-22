#!/usr/bin/env node

// External imports
import * as dotenv from "dotenv";
import sql from "mssql";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

// Internal imports
import { UpdateDataTool } from "./tools/UpdateDataTool.js";
import { InsertDataTool } from "./tools/InsertDataTool.js";
import { ReadDataTool } from "./tools/ReadDataTool.js";
import { CreateTableTool } from "./tools/CreateTableTool.js";
import { CreateIndexTool } from "./tools/CreateIndexTool.js";
import { CreateStoredProcedureTool } from "./tools/CreateStoredProcedureTool.js";
import { AlterStoredProcedureTool } from "./tools/AlterStoredProcedureTool.js";
import { ListTableTool } from "./tools/ListTableTool.js";
import { DropTableTool } from "./tools/DropTableTool.js";
import { DefaultAzureCredential, InteractiveBrowserCredential } from "@azure/identity";
import { DescribeTableTool } from "./tools/DescribeTableTool.js";

// MSSQL Database connection configuration
// const credential = new DefaultAzureCredential();

// Globals for connection and token reuse
let globalSqlPool: sql.ConnectionPool | null = null;
let globalAccessToken: string | null = null;
let globalTokenExpiresOn: Date | null = null;

// Function to create SQL config with fresh access token, returns token and expiry
export async function createSqlConfig(): Promise<{ config: sql.config | string, token?: string, expiresOn?: Date }> {
  // Check if we should use local mode
  const authType = process.env.AUTH_TYPE?.toLowerCase();
  const connectionMode = (process.env.CONNECTION_MODE || (authType === 'sql' ? 'local' : 'azure')).toLowerCase();

  const connectionTimeout = process.env.CONNECTION_TIMEOUT ? parseInt(process.env.CONNECTION_TIMEOUT, 10) : 30;

  if (connectionMode === 'local' || authType === 'sql') {
    // Local mode: prefer an explicit connection string, otherwise build config from env vars
    const connStr = process.env.MSSQL_CONNECTION_STRING;
    if (connStr) {
      return { config: connStr };
    }

    // Build a basic config for SQL Server Authentication (user/password)
    const trustServerCertificate = process.env.TRUST_SERVER_CERTIFICATE?.toLowerCase() === 'true';
    const encrypt = process.env.ENCRYPT?.toLowerCase() === 'true' || false;

    // Support both DB_USER/DB_PASSWORD and SQL_USER/SQL_PASSWORD
    const user = process.env.DB_USER || process.env.SQL_USER;
    const password = process.env.DB_PASSWORD || process.env.SQL_PASSWORD;

    const config: sql.config = {
      user,
      password,
      server: process.env.SERVER_NAME || 'localhost',
      database: process.env.DATABASE_NAME,
      options: {
        encrypt,
        trustServerCertificate,
      },
      connectionTimeout: connectionTimeout * 1000,
    } as any;

    return { config };
  }

  // Default: Azure AD access token authentication for Azure SQL
  const credential = new InteractiveBrowserCredential({
    redirectUri: 'http://localhost',
  });
  const accessToken = await credential.getToken('https://database.windows.net/.default');

  const trustServerCertificate = process.env.TRUST_SERVER_CERTIFICATE?.toLowerCase() === 'true';

  return {
    config: {
      server: process.env.SERVER_NAME!,
      database: process.env.DATABASE_NAME!,
      options: {
        encrypt: true,
        trustServerCertificate,
      },
      authentication: {
        type: 'azure-active-directory-access-token',
        options: {
          token: accessToken?.token!,
        },
      },
      connectionTimeout: connectionTimeout * 1000, // convert seconds to milliseconds
    },
    token: accessToken?.token!,
    expiresOn: accessToken?.expiresOnTimestamp ? new Date(accessToken.expiresOnTimestamp) : new Date(Date.now() + 30 * 60 * 1000),
  };
}

const updateDataTool = new UpdateDataTool();
const insertDataTool = new InsertDataTool();
const readDataTool = new ReadDataTool();
const createTableTool = new CreateTableTool();
const createIndexTool = new CreateIndexTool();
const createStoredProcedureTool = new CreateStoredProcedureTool();
const alterStoredProcedureTool = new AlterStoredProcedureTool();
const listTableTool = new ListTableTool();
const dropTableTool = new DropTableTool();
const describeTableTool = new DescribeTableTool();

const server = new Server(
  {
    name: "mssql-mcp-server",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

// Read READONLY env variable
const isReadOnly = process.env.READONLY === "true";

// Request handlers

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: isReadOnly
    ? [listTableTool, readDataTool, describeTableTool] // todo: add searchDataTool to the list of tools available in readonly mode once implemented
    : [insertDataTool, readDataTool, describeTableTool, updateDataTool, createTableTool, createIndexTool, createStoredProcedureTool, alterStoredProcedureTool, dropTableTool, listTableTool], // add all new tools here
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    let result;
    switch (name) {
      case insertDataTool.name:
        result = await insertDataTool.run(args);
        break;
      case readDataTool.name:
        result = await readDataTool.run(args);
        break;
      case updateDataTool.name:
        result = await updateDataTool.run(args);
        break;
      case createTableTool.name:
        result = await createTableTool.run(args);
        break;
      case createIndexTool.name:
        result = await createIndexTool.run(args);
        break;
      case createStoredProcedureTool.name:
        result = await createStoredProcedureTool.run(args);
        break;
      case alterStoredProcedureTool.name:
        result = await alterStoredProcedureTool.run(args);
        break;
      case listTableTool.name:
        result = await listTableTool.run(args);
        break;
      case dropTableTool.name:
        result = await dropTableTool.run(args);
        break;
      case describeTableTool.name:
        if (!args || typeof args.tableName !== "string") {
          return {
            content: [{ type: "text", text: `Missing or invalid 'tableName' argument for describe_table tool.` }],
            isError: true,
          };
        }
        result = await describeTableTool.run(args as { tableName: string });
        break;
      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return {
      content: [{ type: "text", text: `Error occurred: ${error}` }],
      isError: true,
    };
  }
});

// Server startup
async function runServer() {
  try {
    const transport = new StdioServerTransport();
    await server.connect(transport);
  } catch (error) {
    console.error("Fatal error running server:", error);
    process.exit(1);
  }
}

runServer().catch((error) => {
  console.error("Fatal error running server:", error);
  process.exit(1);
});

// Connect to SQL only when handling a request

async function ensureSqlConnection() {
  const authType = process.env.AUTH_TYPE?.toLowerCase();
  const connectionMode = (process.env.CONNECTION_MODE || (authType === 'sql' ? 'local' : 'azure')).toLowerCase();

  if (connectionMode === 'azure' && authType !== 'sql') {
    // If we have a pool and it's connected, and the token is still valid, reuse it
    if (
      globalSqlPool &&
      globalSqlPool.connected &&
      globalAccessToken &&
      globalTokenExpiresOn &&
      globalTokenExpiresOn > new Date(Date.now() + 2 * 60 * 1000) // 2 min buffer
    ) {
      return;
    }

    // Otherwise, get a new token and reconnect
    const { config, token, expiresOn } = await createSqlConfig();
    globalAccessToken = token || null;
    globalTokenExpiresOn = expiresOn || null;

    // Close old pool if exists
    if (globalSqlPool && globalSqlPool.connected) {
      await globalSqlPool.close();
    }

    globalSqlPool = await sql.connect(config as any);
    return;
  }

  // Local connection mode
  if (globalSqlPool && globalSqlPool.connected) {
    return;
  }

  const { config } = await createSqlConfig();

  if (globalSqlPool && globalSqlPool.connected) {
    await globalSqlPool.close();
  }

  globalSqlPool = await sql.connect(config as any);
}

// Patch all tool handlers to ensure SQL connection before running
function wrapToolRun(tool: { run: (...args: any[]) => Promise<any> }) {
  const originalRun = tool.run.bind(tool);
  tool.run = async function (...args: any[]) {
    await ensureSqlConnection();
    return originalRun(...args);
  };
}

[insertDataTool, readDataTool, updateDataTool, createTableTool, createIndexTool, createStoredProcedureTool, alterStoredProcedureTool, dropTableTool, listTableTool, describeTableTool].forEach(wrapToolRun);