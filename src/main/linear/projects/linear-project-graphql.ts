// Why: agent listings read every page, so they skip the heavy fields they never return.
const MIO_PROJECT_SUMMARY_FIELDS = `
  id
  slugId
  name
  url
  color
  icon
  updatedAt
  status {
    id
    name
    type
    color
  }
  teams(first: 10) {
    nodes {
      id
      name
      key
    }
  }
`

const MIO_PROJECT_EXTRA_FIELDS = `
  description
  content
  health
  priority
  priorityLabel
  progress
  scope
  issueCountHistory
  completedIssueCountHistory
  startDate
  targetDate
  createdAt
  completedAt
  canceledAt
  startedAt
  lead {
    id
    displayName
    avatarUrl
  }
  members(first: 10) {
    nodes {
      id
      displayName
      avatarUrl
    }
  }
  labels(first: 20) {
    nodes {
      id
      name
      color
    }
  }
`

export const MIO_PROJECT_FIELDS = `
  ${MIO_PROJECT_SUMMARY_FIELDS}
  ${MIO_PROJECT_EXTRA_FIELDS}
`

const MIO_PROJECT_LIST_FIELDS = `
  ${MIO_PROJECT_SUMMARY_FIELDS}
  ... @include(if: $detail) {
    ${MIO_PROJECT_EXTRA_FIELDS}
  }
`

export const MIO_PROJECT_DETAIL_FIELDS = `
  ${MIO_PROJECT_FIELDS}
  projectMilestones(first: 20) {
    nodes {
      id
      name
      status
      targetDate
      progress
    }
  }
  externalLinks(first: 20) {
    nodes {
      id
      label
      url
    }
  }
  lastUpdate {
    id
    body
    health
    url
    createdAt
    updatedAt
    user {
      id
      displayName
      avatarUrl
    }
  }
`

export const MIO_ISSUE_FIELDS = `
  id
  identifier
  title
  branchName
  description
  url
  priority
  estimate
  updatedAt
  labelIds
  state {
    name
    type
    color
  }
  team {
    id
    name
    key
  }
  assignee {
    id
    displayName
    avatarUrl
  }
  labels(first: 50) {
    nodes {
      id
      name
    }
  }
`

const PAGE_INFO_FIELDS = `pageInfo { hasNextPage endCursor }`

export const PROJECTS_QUERY = `
  query MioLinearProjects(
    $first: Int
    $after: String
    $filter: ProjectFilter
    $orderBy: PaginationOrderBy
    $detail: Boolean = true
  ) {
    projects(first: $first, after: $after, filter: $filter, orderBy: $orderBy) {
      nodes {
        ${MIO_PROJECT_LIST_FIELDS}
      }
      ${PAGE_INFO_FIELDS}
    }
  }
`

export const SEARCH_PROJECTS_QUERY = `
  query MioLinearProjectSearch(
    $term: String!
    $first: Int
    $after: String
    $detail: Boolean = true
  ) {
    searchProjects(term: $term, first: $first, after: $after) {
      nodes {
        ${MIO_PROJECT_LIST_FIELDS}
      }
      ${PAGE_INFO_FIELDS}
    }
  }
`

export const PROJECT_QUERY = `
  query MioLinearProject($id: String!) {
    project(id: $id) {
      ${MIO_PROJECT_DETAIL_FIELDS}
    }
  }
`

export const CREATE_PROJECT_MUTATION = `
  mutation MioLinearProjectCreate($input: ProjectCreateInput!) {
    projectCreate(input: $input) {
      success
      project {
        ${MIO_PROJECT_DETAIL_FIELDS}
      }
    }
  }
`

export const PROJECT_ISSUES_QUERY = `
  query MioLinearProjectIssues(
    $id: String!,
    $first: Int,
    $after: String,
    $orderBy: PaginationOrderBy
  ) {
    project(id: $id) {
      issues(first: $first, after: $after, orderBy: $orderBy) {
        nodes {
          ${MIO_ISSUE_FIELDS}
        }
        ${PAGE_INFO_FIELDS}
      }
    }
  }
`

export const PROJECT_TEAMS_QUERY = `
  query MioLinearProjectTeams($id: String!, $first: Int, $after: String) {
    project(id: $id) {
      teams(first: $first, after: $after) {
        nodes {
          id
          name
          key
        }
        ${PAGE_INFO_FIELDS}
      }
    }
  }
`
