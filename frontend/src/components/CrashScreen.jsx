import { Component } from 'react';
import styles from './CrashScreen.module.css';

/** Without this, any error while drawing leaves an empty page. Reloading returns to the same room. */
export default class CrashScreen extends Component {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className={styles.screen} role="alert">
        <h1>Trang bị lỗi rồi</h1>
        <p>Tải lại là chơi tiếp được. Đang ở trong phòng thì vẫn vào lại đúng phòng đó.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Tải lại trang
        </button>
        <a href="/">Về trang chủ</a>
      </main>
    );
  }
}
