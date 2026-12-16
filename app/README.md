# DIO POINTS 原生手机客户端（Flutter · Android & iOS）

面向终端会员用户的原生跨端移动客户端，仅包含会员端能力（无扫码枪及后台管理功能）：

- 双通道登录：用户名/密码注册登录、微信小程序扫码同步登录
- 登录页右上角支持动态切换后端服务器地址，默认连接 `https://mujinsong.top/dio_wapp/api/v1`
- 首页会员积分卡、可复制会员编号、动态身份码展示（给工作人员扫码加分）
- 积分商店按团体筛选、关键字搜索、仅可兑换过滤、幂等兑换及异常请求恢复
- 兑换订单列表、核销二维码展示、订单幂等取消与积分流水明细
- 个人资料昵称修改、微信账号绑定用户名/密码、登录密码修改

## 本地检查与测试

```sh
cd app
flutter pub get
flutter analyze
flutter test
```

## 构建发布包

- **Android APK**：
  ```sh
  cd app
  flutter build apk --release --dart-define=DIO_API_BASE_URL=https://mujinsong.top/dio_wapp/api/v1
  ```
  或推送到 GitHub 后，从 GitHub Actions `verify-flutter` Job 自动产出的 `dio-points-android-apk` Artifact 下载已编译好的 Release APK。
- **iOS**：需在 macOS + Xcode 环境中执行 `flutter build ios` 或在 `app/ios/Runner.xcworkspace` 中配置签名后打包（真机安装或分发前请配置开发者签名证书）。
