import sql from "mssql";
import { Tool } from "@modelcontextprotocol/sdk/types.js";

export class CreateStoredProcedureTool implements Tool {
	[key: string]: any;
	name = "create_stored_procedure";
	description = `Creates a new stored procedure following standard template with JSON parameters, pagination, error handling, and JSON output. Supports list/dashboard/get operations with consistent signature patterns.`;

	inputSchema = {
		type: "object",
		properties: {
			procedureName: {
				type: "string",
				description: "Name of the stored procedure (e.g., 'prc_ListUsers', 'prc_GetDashboard')"
			},
			procedureType: {
				type: "string",
				enum: ["list", "get", "create"],
				description: "Type of procedure: 'list' (paginated with search/filter), 'get' (single record), 'create' (insert/update operations)"
			},
			baseTable: {
				type: "string",
				description: "Primary table name for the procedure (e.g., 'users', 'orders', 'products')"
			},
			keyParameters: {
				type: "array",
				items: { type: "string" },
				description: "Key parameters for the procedure (e.g., ['@UserID BIGINT', '@VendorID BIGINT']). Use SQL parameter syntax."
			},
			selectFields: {
				type: "array",
				items: { type: "string" },
				description: "Fields to select and return in JSON (e.g., ['id', 'name', 'email', 'created_at'])"
			},
			joinTables: {
				type: "array",
				items: {
					type: "object",
					properties: {
						table: { type: "string" },
						alias: { type: "string" },
						joinType: { type: "string", enum: ["INNER", "LEFT", "RIGHT"] },
						condition: { type: "string" }
					}
				},
				description: "Tables to join (e.g., [{'table': 'vendors', 'alias': 'v', 'joinType': 'INNER', 'condition': 'v.id = o.vendor_id'}])"
			},
			whereConditions: {
				type: "array",
				items: { type: "string" },
				description: "Additional WHERE conditions (e.g., ['o.deleted_at IS NULL', '@UserID IS NULL OR o.user_id = @UserID'])"
			},
			sortableFields: {
				type: "array",
				items: { type: "string" },
				description: "Fields that can be sorted (e.g., ['created_at', 'total_price', 'status'])"
			},
			searchableFields: {
				type: "array",
				items: { type: "string" },
				description: "Fields that support full-text search (e.g., ['o.search_text', 'v.search_text'])"
			},
			includeStatusFilter: {
				type: "boolean",
				description: "Whether to include status filtering functionality",
				default: false
			}
		},
		required: ["procedureName", "procedureType", "baseTable", "selectFields"],
	} as any;

	async run(params: any) {
		try {
			const {
				procedureName,
				procedureType,
				baseTable,
				keyParameters = [],
				selectFields = [],
				joinTables = [],
				whereConditions = [],
				sortableFields = ['created_at'],
				searchableFields = [],
				includeStatusFilter = false
			} = params;

			const procedure = this.generateStoredProcedure({
				procedureName,
				procedureType,
				baseTable,
				keyParameters,
				selectFields,
				joinTables,
				whereConditions,
				sortableFields,
				searchableFields,
				includeStatusFilter
			});

			// Execute the CREATE PROCEDURE statement
			const request = new sql.Request();
			await request.query(procedure);

			return {
				success: true,
				message: `Stored procedure '${procedureName}' created successfully.`,
				procedure: procedure
			};
		} catch (error) {
			console.error("Error creating stored procedure:", error);
			return {
				success: false,
				message: `Failed to create stored procedure: ${error}`,
			};
		}
	}

	private generateStoredProcedure(config: any): string {
		const {
			procedureName,
			procedureType,
			baseTable,
			keyParameters,
			selectFields,
			joinTables,
			whereConditions,
			sortableFields,
			searchableFields,
			includeStatusFilter
		} = config;

		// Generate parameter signature
		const paramSignature = this.generateParameterSignature(procedureType, keyParameters);

		// Generate procedure body based on type
		let procedureBody = '';

		switch (procedureType) {
			case 'list':
				procedureBody = this.generateListProcedure(config);
				break;
			case 'get':
				procedureBody = this.generateGetProcedure(config);
				break;
			case 'create':
				procedureBody = this.generateCreateProcedure(config);
				break;
		}

		return `CREATE PROCEDURE dbo.${procedureName} ${paramSignature}
AS
BEGIN
	SET NOCOUNT ON;

	DECLARE
		@ErrorMessage NVARCHAR(4000),
		@ErrorSeverity INT,
		@ErrorState INT;

	BEGIN TRY
${procedureBody}
	END TRY
	BEGIN CATCH
		SET @ErrorMessage = ERROR_MESSAGE();
		SET @ErrorSeverity = ERROR_SEVERITY();
		SET @ErrorState = ERROR_STATE();

		${procedureType === 'list' ? `
		SET @TotalCount = 0;
		SET @TotalPages = 0;
		SET @Result = '[]';` : procedureType === 'get' ? `
		SET @Result = '{}';` : `
		SET @Result = '{}';`}

		RAISERROR (@ErrorMessage, @ErrorSeverity, @ErrorState);
	END CATCH
END
GO`;
	}

	private generateParameterSignature(procedureType: string, keyParameters: string[]): string {
		const keyParams = keyParameters.length > 0 ? keyParameters.join(',\n										  ') + ',' : '';

		switch (procedureType) {
			case 'list':
				return `${keyParams}
										  @Parameters NVARCHAR(MAX),
										  @TotalCount INT OUTPUT,
										  @TotalPages INT OUTPUT,
										  @Result NVARCHAR(MAX) OUTPUT`;
			case 'get':
				return `${keyParams}
										  @Result NVARCHAR(MAX) OUTPUT`;
			case 'create':
				return `${keyParams}
										  @Parameters NVARCHAR(MAX),
										  @Result NVARCHAR(MAX) OUTPUT`;
			default:
				return '@Result NVARCHAR(MAX) OUTPUT';
		}
	}

	private generateListProcedure(config: any): string {
		const { baseTable, selectFields, joinTables, whereConditions, sortableFields, searchableFields, includeStatusFilter } = config;

		const tableAlias = baseTable.charAt(0);
		const joinClause = joinTables.map((join: any) =>
			`\t\t\t\t ${join.joinType} JOIN dbo.${join.table} ${join.alias} ON ${join.condition}`
		).join('\n');

		const whereClause = whereConditions.length > 0 ?
			'\t\t\t\tWHERE ' + whereConditions.join('\n\t\t\t\t  AND ') :
			`\t\t\tWHERE ${tableAlias}.deleted_at IS NULL`;

		const sortCases = sortableFields.map((field: string) =>
			`\t\t\t\t\t   , CASE WHEN @SortBy = '${field}' AND @SortOrder = 'ASC' THEN ${tableAlias}.${field} END ASC
\t\t\t\t\t   , CASE WHEN @SortBy = '${field}' AND @SortOrder = 'DESC' THEN ${tableAlias}.${field} END DESC`
		).join('\n');

		const searchConditions = searchableFields.length > 0 ?
			`\t\t\t\t  AND (@HasSearchTerm = 0 OR ${searchableFields.map((field: string) => `CONTAINS (${field}, @FullTextSearchTerm)`).join('\n\t\t\t\t\tOR ')})` :
			'';

		const statusFilterSection = includeStatusFilter ? `
		-- Status filter table
		DROP TABLE IF EXISTS #StatusFilter;
		SELECT TRIM([value]) AS Status
		INTO #StatusFilter
		FROM OPENJSON(JSON_QUERY(@Parameters, '$.statuses'))
		WHERE JSON_QUERY(@Parameters, '$.statuses') IS NOT NULL;

		DECLARE @HasStatusFilter BIT = IIF(EXISTS (
			SELECT 1
			FROM #StatusFilter
			), 1, 0);` : '';

		const statusFilterCondition = includeStatusFilter ?
			`\t\t\t\t  AND (@HasStatusFilter = 0 OR ${tableAlias}.status IN (
\t\t\t\t\tSELECT Status
\t\t\t\t\tFROM #StatusFilter
\t\t\t\t\t))` : '';

		return `\t\t-- Parse JSON parameters
\t\tDECLARE
\t\t\t@Page INT = ISNULL(JSON_VALUE(@Parameters, '$.page'), 1),
\t\t\t@PageSize INT = ISNULL(JSON_VALUE(@Parameters, '$.pageSize'), 10),
\t\t\t@SearchTerm NVARCHAR(255) = LTRIM(RTRIM(JSON_VALUE(@Parameters, '$.searchTerm'))),
\t\t\t@SortBy NVARCHAR(50) = ISNULL(JSON_VALUE(@Parameters, '$.sortBy'), 'created_at'),
\t\t\t@SortOrder NVARCHAR(10) = ISNULL(JSON_VALUE(@Parameters, '$.sortOrder'), 'DESC');

\t\tSET @Page = CASE WHEN @Page < 1 THEN 1 ELSE @Page END;
\t\tSET @PageSize = CASE WHEN @PageSize < 1 THEN 10 ELSE @PageSize END;
\t\tDECLARE @Offset INT = (@Page - 1) * @PageSize;

\t\tDECLARE @HasSearchTerm BIT = CASE WHEN @SearchTerm IS NULL OR LEN(@SearchTerm) = 0 THEN 0 ELSE 1 END;

\t\t-- Full-Text search term formatting
\t\tDECLARE @FullTextSearchTerm NVARCHAR(510) = 'a'

\t\tIF @HasSearchTerm = 1
\t\t\tBEGIN
\t\t\t\tSET @SearchTerm = REPLACE(@SearchTerm, '"', '""');
\t\t\t\tSET @FullTextSearchTerm = '"' + @SearchTerm + '*"';
\t\t\tEND
${statusFilterSection}

\t\t-- Core filtering
\t\t;
\t\tWITH
\t\t\tFilteredRecords AS (
\t\t\t\tSELECT ${selectFields.map((field: string) => `${tableAlias}.${field}`).join('\n\t\t\t\t\t , ')}
\t\t\t\tFROM dbo.${baseTable} ${tableAlias}
${joinClause}
${whereClause}${statusFilterCondition}${searchConditions}
\t\t\t\t)
\t\t  , RecordCounts AS (
\t\t\t\tSELECT COUNT(*) AS TotalCount
\t\t\t\tFROM FilteredRecords
\t\t\t\t)
\t\t  , PagedRecords AS (
\t\t\t\tSELECT *
\t\t\t\tFROM FilteredRecords
\t\t\t\tORDER BY CASE WHEN @SortBy = 'created_at' AND @SortOrder = 'ASC' THEN created_at END ASC
\t\t\t\t\t   , CASE WHEN @SortBy = 'created_at' AND @SortOrder = 'DESC' THEN created_at END DESC${sortCases}, created_at DESC
\t\t\t\tOFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY
\t\t\t\t)
\t\t  , FinalResult AS (
\t\t\t\tSELECT ${selectFields.join('\n\t\t\t\t\t , ')}
\t\t\t\tFROM PagedRecords
\t\t\t\t)
\t\tSELECT @TotalCount = (
\t\t\tSELECT TotalCount
\t\t\tFROM RecordCounts
\t\t\t)
\t\t\t , @TotalPages = CASE
\t\t\t\t\t\t\t\tWHEN (
\t\t\t\t\t\t\t\t\t\tSELECT TotalCount
\t\t\t\t\t\t\t\t\t\tFROM RecordCounts
\t\t\t\t\t\t\t\t\t\t) = 0 THEN 1
\t\t\t\t\t\t\t\tELSE CEILING(1.0 * (
\t\t\t\t\t\t\t\t\tSELECT TotalCount
\t\t\t\t\t\t\t\t\tFROM RecordCounts
\t\t\t\t\t\t\t\t\t) / @PageSize)
\t\t\t\tEND
\t\t\t , @Result = (
\t\t\tSELECT *
\t\t\tFROM FinalResult
\t\t\tFOR JSON PATH
\t\t\t);

\t\tIF @Result IS NULL SET @Result = '[]';`;
	}

	private generateGetProcedure(config: any): string {
		const { baseTable, selectFields, joinTables, whereConditions } = config;

		const tableAlias = baseTable.charAt(0);
		const joinClause = joinTables.map((join: any) =>
			`\t\t\t\tINNER JOIN dbo.${join.table} ${join.alias} ON ${join.condition}`
		).join('\n');

		const whereClause = whereConditions.length > 0 ?
			'WHERE ' + whereConditions.join('\n\t\t\t\t  AND ') :
			`WHERE ${tableAlias}.deleted_at IS NULL`;

		return `\t\tSELECT @Result = (
\t\t\tSELECT ${selectFields.map((field: string) => `${tableAlias}.${field}`).join('\n\t\t\t\t , ')}
\t\t\tFROM dbo.${baseTable} ${tableAlias}
${joinClause}
\t\t\t${whereClause}
\t\t\tFOR JSON PATH, WITHOUT_ARRAY_WRAPPER
\t\t);

\t\tIF @Result IS NULL SET @Result = '{}';`;
	}

	private generateCreateProcedure(config: any): string {
		const { baseTable, selectFields } = config;

		return `\t\t-- Parse JSON parameters for create operation
\t\tDECLARE @Data NVARCHAR(MAX) = JSON_QUERY(@Parameters, '$.data');
\t\t
\t\t-- TODO: Add your specific create/insert/update logic here
\t\t-- Example: Parse individual fields from @Data JSON
\t\t-- DECLARE @Name NVARCHAR(255) = JSON_VALUE(@Data, '$.name');
\t\t-- DECLARE @Email NVARCHAR(255) = JSON_VALUE(@Data, '$.email');
\t\t
\t\t-- Perform the create operation
\t\t-- INSERT INTO dbo.${baseTable} (name, email, created_at)
\t\t-- VALUES (@Name, @Email, GETUTCDATE());
\t\t
\t\tSELECT @Result = (
\t\t\tSELECT 'Create operation completed for ${baseTable}' AS message
\t\t\t\t , GETUTCDATE() AS timestamp
\t\t\tFOR JSON PATH, WITHOUT_ARRAY_WRAPPER
\t\t);

\t\tIF @Result IS NULL SET @Result = '{}';`;
	}
}