import type {
  CreateRepoResult,
  GitHubClient,
  GitHubRepo,
  GitHubSession,
} from './github';

/**
 * GitHub for the e2e tests: no network, no VS Code sign-in. A repository
 * it "creates" gets the clone address `cloneUrlFor` gives, a bare
 * repository the test made.
 */
export class FakeGitHub implements GitHubClient {
  /** The token of the session that exists; undefined before signing in. */
  session: string | undefined;
  /** The account the sign-in gives. */
  account = 'writer';
  /** What the next sign-in gives: a token, or undefined for cancelled. */
  signInToken: string | undefined = 'gho_fake_token_for_tests';
  /** Names GitHub says are taken. */
  readonly taken = new Set<string>();
  /** The repositories the account has. */
  readonly repos: GitHubRepo[] = [];
  /** Where a created repository's clone address points. */
  cloneUrlFor: (name: string) => string = (name) => `/nowhere/${name}.git`;
  /** Every call, as `method name`, oldest first. */
  readonly calls: string[] = [];

  token(): Promise<string | undefined> {
    this.calls.push('token');
    return Promise.resolve(this.session);
  }

  signIn(again = false): Promise<GitHubSession | undefined> {
    this.calls.push(again ? 'signIn again' : 'signIn');
    if (!again && this.session) {
      return Promise.resolve({ token: this.session, account: this.account });
    }
    this.session = this.signInToken;
    return Promise.resolve(
      this.session ? { token: this.session, account: this.account } : undefined,
    );
  }

  createRepo(
    token: string,
    name: string,
    description: string,
  ): Promise<CreateRepoResult> {
    this.calls.push(`createRepo ${name}`);
    if (token !== this.session) {
      return Promise.resolve({
        kind: 'failed',
        message: 'Bad credentials (401)',
      });
    }
    if (this.taken.has(name)) {
      return Promise.resolve({ kind: 'taken' });
    }
    const repo: GitHubRepo = {
      fullName: `${this.account}/${name}`,
      cloneUrl: this.cloneUrlFor(name),
      htmlUrl: `https://github.com/${this.account}/${name}`,
      private: true,
      description,
    };
    this.repos.unshift(repo);
    this.taken.add(name);
    return Promise.resolve({ kind: 'created', repo });
  }

  listRepos(token: string): Promise<GitHubRepo[]> {
    this.calls.push('listRepos');
    if (token !== this.session) {
      return Promise.reject(new Error('Bad credentials (401)'));
    }
    return Promise.resolve([...this.repos]);
  }

  /** Back to the start: signed out, no repositories. */
  reset(): void {
    this.session = undefined;
    this.account = 'writer';
    this.signInToken = 'gho_fake_token_for_tests';
    this.taken.clear();
    this.repos.length = 0;
    this.cloneUrlFor = (name) => `/nowhere/${name}.git`;
    this.calls.length = 0;
  }
}
