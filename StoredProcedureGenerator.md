# Stored Procedure Generator Tool

The `create_stored_procedure` tool generates stored procedures following your standardized template with JSON parameters, pagination, error handling, and JSON output.

## Features

- **Consistent Signature**: Follows your template with `@Parameters NVARCHAR(MAX)`, `@TotalCount INT OUTPUT`, `@TotalPages INT OUTPUT`, `@Result NVARCHAR(MAX) OUTPUT`
- **JSON Parameter Parsing**: Automatic parsing of page, pageSize, searchTerm, sortBy, sortOrder
- **Full-Text Search**: Support for CONTAINS() searches across specified fields
- **Status Filtering**: Optional status filtering with JSON array support
- **Error Handling**: Standard TRY/CATCH with proper error propagation
- **Pagination**: Built-in OFFSET/FETCH pagination logic
- **CTE Structure**: Uses Common Table Expressions for clean, readable SQL

## Procedure Types

### 1. List Procedures (`procedureType: "list"`)
For paginated data retrieval with search and filtering.

**Example:**
```json
{
  "procedureName": "prc_ListCustomers",
  "procedureType": "list",
  "baseTable": "customers",
  "keyParameters": ["@VendorID BIGINT"],
  "selectFields": ["id", "public_id", "name", "email", "status", "created_at"],
  "joinTables": [
    {
      "table": "vendors",
      "alias": "v", 
      "joinType": "INNER",
      "condition": "v.id = c.vendor_id"
    }
  ],
  "whereConditions": [
    "c.deleted_at IS NULL",
    "@VendorID IS NULL OR c.vendor_id = @VendorID"
  ],
  "sortableFields": ["created_at", "name", "status"],
  "searchableFields": ["c.search_text", "v.search_text"],
  "includeStatusFilter": true
}
```

### 2. Get Procedures (`procedureType: "get"`)
For single record retrieval.

**Example:**
```json
{
  "procedureName": "prc_GetCustomer", 
  "procedureType": "get",
  "baseTable": "customers",
  "keyParameters": ["@CustomerID BIGINT"],
  "selectFields": ["id", "public_id", "name", "email", "phone", "created_at"],
  "joinTables": [
    {
      "table": "vendors",
      "alias": "v",
      "joinType": "INNER", 
      "condition": "v.id = c.vendor_id"
    }
  ],
  "whereConditions": ["c.id = @CustomerID", "c.deleted_at IS NULL"]
}
```

### 3. Create Procedures (`procedureType: "create"`)
For insert/update operations with JSON input.

**Example:**
```json
{
  "procedureName": "prc_CreateCustomer",
  "procedureType": "create", 
  "baseTable": "customers",
  "keyParameters": ["@VendorID BIGINT"],
  "selectFields": ["id", "public_id", "name", "email"]
}
```

## Generated Signature Examples

### List Procedure
```sql
CREATE PROCEDURE dbo.prc_ListCustomers 
    @VendorID BIGINT,
    @Parameters NVARCHAR(MAX),
    @TotalCount INT OUTPUT,
    @TotalPages INT OUTPUT,
    @Result NVARCHAR(MAX) OUTPUT
```

### Get Procedure  
```sql
CREATE PROCEDURE dbo.prc_GetCustomer
    @CustomerID BIGINT,
    @Result NVARCHAR(MAX) OUTPUT
```

### Create Procedure
```sql
CREATE PROCEDURE dbo.prc_CreateCustomer
    @VendorID BIGINT,
    @Parameters NVARCHAR(MAX),
    @Result NVARCHAR(MAX) OUTPUT
```

## Usage via MCP

```javascript
// Create a list procedure
await mcp_mssql_nodejs_create_stored_procedure({
  procedureName: "prc_ListLaybuyOrders",
  procedureType: "list", 
  baseTable: "laybuy_orders",
  keyParameters: ["@VendorID BIGINT"],
  selectFields: ["public_id", "status", "total_price", "created_at"],
  joinTables: [
    {
      "table": "vendors",
      "alias": "v",
      "joinType": "INNER",
      "condition": "v.id = o.vendor_id"
    }
  ],
  "whereConditions": [
    "o.deleted_at IS NULL",
    "@VendorID IS NULL OR o.vendor_id = @VendorID"
  ],
  "sortableFields": ["created_at", "total_price", "status"],
  "searchableFields": ["o.search_text", "v.search_text"],
  "includeStatusFilter": true
});

// Create a create procedure
await mcp_mssql_nodejs_create_stored_procedure({
  procedureName: "prc_CreateLaybuyOrder",
  procedureType: "create",
  baseTable: "laybuy_orders", 
  keyParameters: ["@VendorID BIGINT"],
  selectFields: ["public_id", "status", "total_price"]
});
```

## Standard Features Included

- **JSON Parameter Parsing**: `$.page`, `$.pageSize`, `$.searchTerm`, `$.sortBy`, `$.sortOrder`
- **Full-Text Search**: Automatic `CONTAINS()` implementation with wildcard support
- **Status Filtering**: `$.statuses` array support with temp table
- **Pagination**: OFFSET/FETCH with proper total count and page calculations
- **Error Handling**: Standard TRY/CATCH with output parameter cleanup
- **CTE Structure**: FilteredRecords → RecordCounts → PagedRecords → FinalResult
- **JSON Output**: `FOR JSON PATH` with null handling

This tool generates production-ready stored procedures that match your existing codebase patterns!